import type { TrafficCar, TrafficEvent } from '../contracts/traffic';
import type { WeatherState } from '../contracts/weather';
import { headingOf } from '../contracts/geo';
import { CAR_COLORS, CAR_TYPES } from './carTypes';
import type { PathPoint } from './path';
import type { Random } from './random';
import { pickWeighted } from './random';
import type { Edge, GraphNode, Lane, Movement, Piece } from './roadGraph';
import { armsWithTraffic, lanesOf, movesOf } from './roadGraph';
import { lightAt, mayGo } from './signals';
import { plateOf } from '../vehicle/model/plate';

/** Cars that follow lanes, keep their distance and give way. No three.js and no physics here. */

const ACCELERATION = 2;
const BRAKING = 2.5;
const HARD_BRAKING = 9;
const STANDING_GAP = 2;
const TIME_GAP = 1.2;
/** The route is always planned this far ahead, metres. */
const PLAN_AHEAD = 70;
/** Seconds after which a driver stops being polite at a junction. */
const PATIENCE = 6;
/** A car with the right of way that arrives sooner than this goes first, seconds. */
const YIELD_TIME = 3.5;
/** Cars that hit something continue after standing still for this long, seconds. */
const SHOCK_TIME = 4;

export interface Obstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly vx: number;
  readonly vz: number;
}

export interface CarSurroundings {
  readonly time: number;
  /** The player's car. */
  readonly player: { readonly x: number; readonly z: number; readonly heading: number; readonly vx: number; readonly vz: number };
  /** Everything on the road that is not a driving car: the player, people, crashed cars. */
  readonly obstacles: readonly Obstacle[];
  readonly weather: Pick<WeatherState, 'wetness' | 'visibility'>;
  isVisible(x: number, z: number): boolean;
}

/** `end` is a road that leads nowhere, such as a one-way street at the edge of the map. */
type Reason = 'none' | 'light' | 'yield' | 'queue' | 'obstacle' | 'end';

interface Hold {
  readonly move: Movement;
  /** Odometer reading at which the tail has left the junction, once the nose has. */
  freeAt: number;
}

/** A sideways shift that fades out over some distance: a lane change, or the way back after a crash. */
interface Shift {
  x: number;
  z: number;
  turn: number;
  left: number;
  total: number;
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface Car extends TrafficCar {
  x: number;
  z: number;
  heading: number;
  speed: number;
  readonly type: number;
  readonly color: number;
  /** Number plate as in vehicle/model/plate.ts. */
  readonly plate: number;
  /** 0.8 careful, 1.1 hurried. */
  readonly temper: number;
  readonly before: Pose;
  readonly now: Pose;
  /** `driving` follows the route, `loose` is moved by the physics engine after a crash. */
  mode: 'driving' | 'loose';
  /** Current piece first. */
  route: Piece[];
  s: number;
  odometer: number;
  shift: Shift;
  holds: Hold[];
  braking: boolean;
  /** -1 left, 1 right. */
  signal: -1 | 0 | 1;
  reason: Reason;
  /** Seconds without moving for the current reason. */
  stuck: number;
  /** Seconds at the stop line without being let in. */
  waited: number;
  honkIn: number;
  looseFor: number;
  restFor: number;
  next: Movement | null;
  nextDistance: number;
  gone: boolean;
}

export class CarSim {
  readonly cars: Car[] = [];
  readonly #random: Random;
  readonly #emit: (event: TrafficEvent) => void;
  readonly #holds = new Map<GraphNode, { car: Car; move: Movement }[]>();
  readonly #onPiece = new Map<Piece, Car[]>();
  readonly #approaching = new Map<GraphNode, Car[]>();
  readonly #point: PathPoint = { x: 0, z: 0, dx: 0, dz: 0 };

  readonly #seed: number;
  #spawned = 0;

  /** `seed` decides the number plates. */
  constructor(random: Random, emit: (event: TrafficEvent) => void, seed = 0) {
    this.#seed = seed;
    this.#random = random;
    this.#emit = emit;
  }

  /** Puts a car on a lane, or returns null when there is no room. */
  spawn(lane: Lane, s: number, moving = true): Car | null {
    // Not over a stop line.
    if (!lane.alive || s < 0 || s > lane.path.length - 4) return null;
    const random = this.#random;
    const p = lane.path.at(s, this.#point);
    const tooClose = (c: Car): boolean => Math.hypot(c.x - p.x, c.z - p.z) < (c.route[0] === lane ? 12 : 5);
    if (this.cars.some(tooClose)) return null;
    const type = pickWeighted(CAR_TYPES.map((t) => t.share), random);
    const temper = 0.8 + random() * 0.28;
    const car: Car = {
      x: p.x, z: p.z, heading: headingOf(p.dx, p.dz), // Slow enough to stop at the end of the lane.
      speed: moving ? Math.min(lane.speed * temper * 0.7, Math.sqrt(4 * Math.max(0, lane.path.length - s - 6))) : 0,
      type, color: CAR_COLORS[pickWeighted(CAR_COLORS.map((c) => c[1]), random)]![0], temper,
      plate: plateOf(this.#seed, this.#spawned++),
      before: pose(), now: pose(),
      mode: 'driving', route: [lane], s, odometer: 0, shift: { x: 0, z: 0, turn: 0, left: 0, total: 1 }, holds: [],
      braking: false, signal: 0, reason: 'none', stuck: 0, waited: 0, honkIn: 2 + random() * 3, looseFor: 0, restFor: 0,
      next: null, nextDistance: Infinity, gone: false,
    };
    writePose(car);
    Object.assign(car.before, car.now);
    this.cars.push(car);
    return car;
  }

  remove(car: Car): void {
    car.gone = true;
    for (const h of car.holds) this.#release(car, h.move);
    car.holds = [];
    const at = this.cars.indexOf(car);
    if (at >= 0) this.cars.splice(at, 1);
  }

  step(dt: number, around: CarSurroundings): void {
    for (const car of [...this.cars]) {
      Object.assign(car.before, car.now);
      if (car.mode === 'loose') this.#recover(car, dt, around);
      else this.#plan(car);
    }
    this.#index(around);
    for (const car of [...this.cars]) if (car.mode === 'driving') this.#drive(car, dt, around);
  }

  /** The physics engine takes over. */
  knock(car: Car): void {
    car.mode = 'loose';
    car.looseFor = 0;
    car.restFor = 0;
    car.signal = 0;
    car.braking = true;
  }

  /** Extends the route and drops roads that were unloaded. */
  #plan(car: Car): void {
    const { route } = car;
    if (!route[0]!.alive) return this.remove(car);
    const dead = route.findIndex((p) => !p.alive);
    if (dead > 0) this.#cutRoute(car, dead);
    let planned = -car.s;
    for (const p of route) planned += p.path.length;
    while ((planned < PLAN_AHEAD || route.at(-1)!.kind === 'move') && route.length < 24) {
      const last = route.at(-1)!;
      const next = last.kind === 'move' ? last.to : this.#choose(last);
      if (!next) break;
      route.push(next);
      planned += next.path.length;
    }
  }

  #cutRoute(car: Car, from: number): void {
    for (const p of car.route.splice(from)) if (p.kind === 'move') this.#releaseHold(car, p);
  }

  #choose(lane: Lane): Movement | null {
    const moves = movesOf(lane.arrival.node).filter((m) => m.from === lane);
    const at = pickWeighted(moves.map(attraction), this.#random);
    return moves[at] ?? null;
  }

  /** Who is where, and who is about to enter which junction. */
  #index(around: CarSurroundings): void {
    this.#onPiece.clear();
    this.#approaching.clear();
    for (const car of this.cars) {
      if (car.mode !== 'driving') continue;
      const piece = car.route[0]!;
      push(this.#onPiece, piece, car);
      car.next = null;
      let distance = piece.path.length - car.s;
      for (let i = 1; i < car.route.length && distance < 50; i++) {
        const p = car.route[i]!;
        if (p.kind === 'move' && !car.holds.some((h) => h.move === p)) {
          car.next = p;
          car.nextDistance = distance;
          const a = p.approach;
          if (!a || mayGo(lightAt(a.plan, a.phase, around.time).light)) push(this.#approaching, p.node, car);
          break;
        }
        distance += p.path.length;
      }
    }
  }

  #drive(car: Car, dt: number, around: CarSurroundings): void {
    const type = CAR_TYPES[car.type]!;
    const wet = around.weather.wetness;
    const v = car.speed;
    const haze = Math.min(1, around.weather.visibility / 250);
    let limit = car.route[0]!.speed * car.temper * (1 - 0.2 * wet) * (0.5 + 0.5 * haze);
    let push = 0;
    let reason: Reason = 'none';
    const timeGap = TIME_GAP * (1 + 0.5 * wet);
    const follow = (gap: number, speed: number, why: Reason): void => {
      const wanted = STANDING_GAP + Math.max(0, v * timeGap + (v * (v - speed)) / (2 * Math.sqrt(ACCELERATION * BRAKING)));
      const strength = (wanted / Math.max(gap, 0.1)) ** 2;
      if (strength <= push) return;
      push = strength;
      reason = why;
    };

    const horizon = Math.min(PLAN_AHEAD, 14 + v * 4);
    let start = -car.s;
    car.signal = 0;
    for (let i = 0; i < car.route.length && start < horizon; i++) {
      const piece = car.route[i]!;
      if (piece.kind === 'move') {
        if (car.signal === 0 && start < 30 && piece.turn !== 'straight') car.signal = piece.turn === 'right' ? 1 : -1;
        const gap = start - type.halfLength;
        // Let in, but the light changed before the car got there.
        if (i > 0 && lightStops(piece, v, gap, around.time)) this.#releaseHold(car, piece);
        if (i > 0 && !car.holds.some((h) => h.move === piece)) {
          const reach = (v * v) / (2 * BRAKING) + 7;
          const why = gap < reach ? this.#enter(car, piece, gap, around) : 'yield';
          if (why !== 'none') {
            // Two metres more than the gap that the car keeps to a car in front: the nose stops at the line.
            follow(Math.max(0.1, gap + STANDING_GAP - 0.4), 0, why);
            car.waited = v < 1 && why === 'yield' ? car.waited + dt : why === 'light' ? 0 : car.waited;
            // The tail of a car that has just left may still hang over the line.
            const last = this.#leader(car, piece.to, false);
            if (last) follow(start + piece.path.length + last.s - CAR_TYPES[last.type]!.halfLength - type.halfLength, last.speed, 'queue');
            break;
          }
        }
      }
      if (i > 0) limit = Math.min(limit, reachable(piece.speed * car.temper, start));
      for (const slow of piece.path.slows) {
        const d = start + slow.s;
        if (d > -3) limit = Math.min(limit, reachable(slow.speed * (1 - 0.15 * wet), d));
      }
      const leader = this.#leader(car, piece, i === 0);
      if (leader) {
        follow(start + leader.s - CAR_TYPES[leader.type]!.halfLength - type.halfLength, leader.speed, leader.reason === 'light' ? 'light' : 'queue');
        break;
      }
      start += piece.path.length;
      if (i === car.route.length - 1) follow(Math.max(0.1, start - type.halfLength), 0, 'end');
    }

    this.#watch(car, horizon, around, follow);

    const free = 1 - (v / Math.max(0.5, limit)) ** 4;
    let a = ACCELERATION * Math.max(-1.6, free - push);
    if (push > 1) a = Math.min(a, ACCELERATION * (1 - push));
    a = Math.max(-HARD_BRAKING * (1 - 0.3 * wet), a);
    car.braking = a < -0.7 || (v < 0.2 && push > 0.5);
    car.speed = Math.max(0, v + a * dt);
    if (car.speed < 0.05 && a <= 0) car.speed = 0;
    this.#advance(car, car.speed * dt);
    this.#wait(car, dt, reason, around);
  }

  #leader(car: Car, piece: Piece, current: boolean): Car | null {
    let best: Car | null = null;
    const look = (list: readonly Car[] | undefined, from: number, to: number): void => {
      for (const o of list ?? []) {
        if (o === car || o.s < from || o.s > to || (o.s === from && this.cars.indexOf(o) < this.cars.indexOf(car))) continue;
        if (!best || o.s < best.s) best = o;
      }
    };
    look(this.#onPiece.get(piece), current ? car.s : -Infinity, Infinity);
    if (piece.kind === 'move') {
      // Turns from the same lane share their first metres.
      for (const m of movesOf(piece.node)) {
        if (m !== piece && m.from === piece.from) look(this.#onPiece.get(m), current ? car.s : -Infinity, 9);
      }
    }
    return best;
  }

  /** Reserves the way through a junction, or says why the car has to wait. */
  #enter(car: Car, move: Movement, gap: number, around: CarSurroundings): Reason {
    const v = car.speed;
    if (lightStops(move, v, gap, around.time)) return 'light';
    const holds = this.#holds.get(move.node) ?? [];
    if (holds.some((h) => h.car !== car && move.conflicts.has(h.move))) return 'yield';
    // Never stop on the junction: the first metres after it must be free.
    const type = CAR_TYPES[car.type]!;
    const room = type.halfLength * 2 + 1.5;
    let beyond = 0;
    // A road can be shorter than a car, so the next ones count too.
    for (let i = car.route.indexOf(move) + 1; i < car.route.length && beyond < room; i++) {
      for (const o of this.#onPiece.get(car.route[i]!) ?? []) {
        if (o !== car && o.speed < 2.5 && beyond + o.s - CAR_TYPES[o.type]!.halfLength < room) return 'queue';
      }
      beyond += car.route[i]!.path.length;
    }
    if (car.waited < PATIENCE && move.conflicts.size > 0) {
      const mine = priority(move);
      for (const o of this.#approaching.get(move.node) ?? []) {
        const theirs = o.next!;
        if (o === car || !move.conflicts.has(theirs)) continue;
        const first = priority(theirs) - mine;
        if (first < 0 || (first === 0 && !(facing(move, theirs) && move.turn === 'left' && theirs.turn !== 'left'))) continue;
        if (o.nextDistance / Math.max(o.speed, 2) < YIELD_TIME) return 'yield';
      }
      if (this.#playerComes(move, around)) return 'yield';
    }
    car.waited = 0;
    car.holds.push({ move, freeAt: Infinity });
    push(this.#holds, move.node, { car, move });
    return 'none';
  }

  #playerComes(move: Movement, { player }: CarSurroundings): boolean {
    const speed = Math.hypot(player.vx, player.vz);
    if (speed < 2) return false;
    // Not when the player follows the same road: then the usual distance is enough.
    const from = move.from.path.at(move.from.path.length, this.#point);
    if ((player.vx * from.dx + player.vz * from.dz) / speed > 0.9) return false;
    for (let t = 0; t <= 3; t += 0.5) {
      if (move.path.project(player.x + player.vx * t, player.z + player.vz * t).distance < 2.5) return true;
    }
    return false;
  }

  /** Looks for things in the way along the real course, including a shift. */
  #watch(car: Car, horizon: number, around: CarSurroundings, follow: (gap: number, speed: number, why: Reason) => void): void {
    const { halfLength, halfWidth } = CAR_TYPES[car.type]!;
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    let near: Obstacle[] | null = null;
    for (const o of around.obstacles) {
      const dx = o.x - car.x, dz = o.z - car.z;
      if (dx * dx + dz * dz > (horizon + 4) ** 2 || dx * fx + dz * fz < 0) continue;
      (near ??= []).push(o);
    }
    if (!near) return;
    const p = this.#point;
    let i = 0, start = -car.s;
    for (let d = 0.5; d < horizon; d += 1) {
      while (i < car.route.length - 1 && d > start + car.route[i]!.path.length) start += car.route[i++]!.path.length;
      car.route[i]!.path.at(d - start, p);
      const fade = shiftWeight(car.shift, d);
      const x = p.x + car.shift.x * fade, z = p.z + car.shift.z * fade;
      for (const o of near) {
        const reach = halfWidth + o.radius + 0.25;
        // Where it will be when the car gets there, but no guesses about the far future.
        const later = Math.min(1.2, d / Math.max(car.speed, 3));
        const hit =
          Math.hypot(o.x - x, o.z - z) < reach || Math.hypot(o.x + o.vx * later - x, o.z + o.vz * later - z) < reach;
        if (!hit) continue;
        const speed = Math.max(0, o.vx * p.dx + o.vz * p.dz);
        return follow(Math.max(0.1, d - halfLength), speed, 'obstacle');
      }
    }
  }

  #advance(car: Car, distance: number): void {
    car.s += distance;
    car.odometer += distance;
    if (car.shift.left > 0) car.shift.left = Math.max(0, car.shift.left - distance);
    while (car.route.length > 1 && car.s >= car.route[0]!.path.length) {
      const left = car.route.shift()!;
      car.s -= left.path.length;
      const hold = left.kind === 'move' ? car.holds.find((h) => h.move === left) : undefined;
      if (hold) hold.freeAt = car.odometer - car.s + CAR_TYPES[car.type]!.halfLength + 0.5;
    }
    for (const h of car.holds.filter((h) => h.freeAt <= car.odometer)) this.#releaseHold(car, h.move);

    const p = car.route[0]!.path.at(car.s, this.#point);
    const { shift } = car;
    const fade = shiftWeight(shift, 0);
    // The nose points along the real course, which a shift bends.
    const slope = shift.left > 0 ? (shiftWeight(shift, 0.5) - fade) / 0.5 : 0;
    car.x = p.x + shift.x * fade;
    car.z = p.z + shift.z * fade;
    car.heading = headingOf(p.dx + shift.x * slope, p.dz + shift.z * slope) + shift.turn * fade;
    writePose(car);
  }

  #wait(car: Car, dt: number, reason: Reason, around: CarSurroundings): void {
    if (car.speed > 0.5) {
      car.stuck = 0;
      car.reason = 'none';
      return;
    }
    if (reason !== car.reason) {
      car.reason = reason;
      car.stuck = 0;
      car.honkIn = 2 + this.#random() * 3;
    }
    if (reason === 'light' || reason === 'none') return;
    car.stuck += dt;
    if (reason === 'obstacle') {
      car.honkIn -= dt;
      if (car.honkIn < 0) {
        car.honkIn = 4 + this.#random() * 8;
        this.#emit({ kind: 'horn', x: car.x, z: car.z, strength: 0.5 + this.#random() * 0.5 });
      }
      if (car.stuck > 3) this.#changeLane(car, around);
    }
    // A knot that does not come undone disappears while nobody looks.
    if (car.stuck > (reason === 'end' ? 1 : 25) && !around.isVisible(car.x, car.z)) this.remove(car);
  }

  #changeLane(car: Car, around: CarSurroundings): void {
    const lane = car.route[0]!;
    if (lane.kind !== 'lane' || car.shift.left > 0 || lane.path.length - car.s < 12) return;
    const lanes = lanesOf(lane.edge)[lane.forward ? 0 : 1];
    for (const to of [lanes[lane.index - 1], lanes[lane.index + 1]]) {
      if (!to) continue;
      const { s } = to.path.project(car.x, car.z);
      const busy =
        (this.#onPiece.get(to) ?? []).some((o) => o.s > s - 8 - o.speed * 1.5 && o.s < s + 11) ||
        around.obstacles.some((o) => {
          const at = to.path.project(o.x, o.z);
          return at.distance < 1.6 + o.radius && at.s > s - 5 && at.s < s + 11;
        });
      if (busy) continue;
      this.#cutRoute(car, 1);
      this.#join(car, to, s, 9);
      this.#plan(car);
      return;
    }
  }

  /** Continues on a piece from where the car stands now, reaching its line after `distance` metres. */
  #join(car: Car, piece: Piece, s: number, distance: number): void {
    const p = piece.path.at(s, this.#point);
    const turn = car.heading - headingOf(p.dx, p.dz);
    car.route = [piece];
    car.s = s;
    car.shift = { x: car.x - p.x, z: car.z - p.z, turn: Math.atan2(Math.sin(turn), Math.cos(turn)), left: distance, total: distance };
    car.stuck = 0;
    car.reason = 'none';
  }

  /** After a crash: stand for a moment, then drive back to the lane or wait to be cleared away. */
  #recover(car: Car, dt: number, around: CarSurroundings): void {
    car.looseFor += dt;
    car.restFor = car.speed < 0.3 ? car.restFor + dt : 0;
    if (car.looseFor > 3) for (const h of car.holds) this.#releaseHold(car, h.move);
    if (car.restFor < SHOCK_TIME) return;
    const up = 1 - 2 * (car.now.qx ** 2 + car.now.qz ** 2);
    const lane = up > 0.95 ? this.#laneNear(car) : null;
    const clear = !around.obstacles.some((o) => {
      const dx = o.x - car.x, dz = o.z - car.z;
      const ahead = dx * Math.sin(car.heading) - dz * Math.cos(car.heading);
      return Math.hypot(dx, dz) > 2.4 && Math.hypot(dx, dz) < 5 && ahead > 0;
    });
    if (lane && clear) {
      for (const h of car.holds) this.#releaseHold(car, h.move);
      car.mode = 'driving';
      car.speed = 0;
      car.braking = false;
      this.#join(car, lane.lane, lane.s, 14);
      this.#plan(car);
      return;
    }
    if (car.restFor > 20 && !around.isVisible(car.x, car.z)) this.remove(car);
  }

  #laneNear(car: Car): { lane: Lane; s: number } | null {
    const seen = new Set<Edge>();
    let best: { lane: Lane; s: number } | null = null;
    let distance = 6;
    for (const p of [car.route[0], ...(car.route[0]?.kind === 'move' ? [car.route[0].from, car.route[0].to] : [])]) {
      if (p?.kind !== 'lane' || !p.alive || seen.has(p.edge)) continue;
      seen.add(p.edge);
      for (const lane of lanesOf(p.edge).flat()) {
        const at = lane.path.project(car.x, car.z);
        const d = lane.path.at(at.s, this.#point);
        if (at.distance >= distance || lane.path.length - at.s < 6) continue;
        if (Math.cos(car.heading - headingOf(d.dx, d.dz)) < 0.6) continue;
        if ((this.#onPiece.get(lane) ?? []).some((o) => Math.abs(o.s - at.s) < 7)) continue;
        distance = at.distance;
        best = { lane, s: at.s };
      }
    }
    return best;
  }

  #releaseHold(car: Car, move: Movement): void {
    car.holds = car.holds.filter((h) => h.move !== move);
    this.#release(car, move);
  }

  #release(car: Car, move: Movement): void {
    const list = this.#holds.get(move.node);
    if (!list) return;
    const left = list.filter((h) => h.car !== car || h.move !== move);
    if (left.length > 0) this.#holds.set(move.node, left);
    else this.#holds.delete(move.node);
  }
}

/** A driver who can no longer stop comfortably passes at yellow. */
function lightStops({ approach }: Movement, speed: number, gap: number, time: number): boolean {
  // The nose is already over the line.
  if (!approach || gap < -0.5) return false;
  const { light } = lightAt(approach.plan, approach.phase, time);
  return !mayGo(light) && (light === 'red' || gap > (speed * speed) / (2 * 3.5));
}

/** Highest speed now from which a car comfortably slows down to `speed` within `distance`. */
function reachable(speed: number, distance: number): number {
  return Math.sqrt(speed * speed + 2 * 1.8 * Math.max(0, distance));
}

function attraction(move: Movement): number {
  const { road, end, start } = move.to.edge;
  const far = move.to.forward ? end.node : start.node;
  if (!movesOf(far).some((m) => m.from === move.to)) return 1e-4;
  const byTurn = { straight: 3, right: 1.2, left: 1, back: 0.05 }[move.turn];
  return (byTurn / (1 + road.class * 0.3)) * (armsWithTraffic(far).length < 2 ? 0.05 : 1);
}

/** Bigger goes first. */
function priority(move: Movement): number {
  const { road } = move.from.edge;
  return road.roundabout ? 100 : -road.class;
}

function facing(a: Movement, b: Movement): boolean {
  const p = a.from.arrival, q = b.from.arrival;
  return p.dx * q.dx + p.dz * q.dz < -0.7;
}

/** 1 at the beginning of a shift and 0 at its end, `ahead` metres from now. */
function shiftWeight(shift: Shift, ahead: number): number {
  const t = Math.min(1, Math.max(0, (shift.left - ahead) / shift.total));
  return t * t * (3 - 2 * t);
}

function pose(): Pose {
  return { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
}

function writePose(car: Car): void {
  const { now } = car;
  now.x = car.x;
  now.y = 0;
  now.z = car.z;
  now.qx = now.qz = 0;
  now.qy = Math.sin(-car.heading / 2);
  now.qw = Math.cos(-car.heading / 2);
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
