import type { TrafficEvent, Walker as PublicWalker } from '../contracts/traffic';
import { headingOf } from '../contracts/geo';
import type { Car, CarSurroundings, Obstacle } from './cars';
import { boxesTouch } from './overlap';
import type { PlayerBox } from './carBodies';
import { Path } from './path';
import type { PathPoint } from './path';
import type { Random } from './random';
import { pickWeighted } from './random';
import type { Arm, GraphNode } from './roadGraph';
import { lightAt } from './signals';
import type { Crosswalk, Pavement, Pavements } from './walkPaths';
import { crossingRule, crosswalkOf, isFootway, walkArms } from './walkPaths';

/** People on pavements. They wait at lights, look before crossing and jump away from the player's car. */

const CROSS_HURRY = 1.2;
/** Seconds without cars that people want before they step on the road. */
const SAFE_GAP = 4.5;
const LOOK_EVERY = 0.3;
const MAX_WAIT = 40;
/** Metres to the left of a one-way road where the opposite carriageway is looked for. */
const MEDIAN_PROBES = [2, 5, 8, 11, 14];
const ROAD_CHECK_STEP = 1.5;
const LIE_TIME = 3;
const RISE_TIME = 1.2;
/** Below this a car pushes people aside instead of knocking them down, m/s. */
const KNOCK_SPEED = 3;

export interface Walker extends PublicWalker {
  x: number;
  z: number;
  heading: number;
  speed: number;
  readonly before: WalkerPose;
  readonly now: WalkerPose;
  readonly look: WalkerLook;
  readonly pace: number;
  /** Place on the pavement, metres to the right of its middle. */
  readonly side: number;
  state: 'walking' | 'waiting' | 'crossing' | 'down';
  path: Path;
  /** 1 along the path, -1 back. */
  way: 1 | -1;
  s: number;
  /** Where the path leads. */
  target: { readonly node: GraphNode; readonly arm: Arm; readonly right: boolean };
  /** What to do after the current wait. */
  crossing: Crossing | null;
  cameBy: Pavement | Arm | null;
  timer: number;
  waited: number;
  /** Away from the path: jumped aside or thrown by a car. */
  offX: number;
  offZ: number;
  vx: number;
  vz: number;
  scaredFor: number;
  gone: boolean;
}

interface Crossing {
  readonly walk: Crosswalk;
  /** True from the left corner of the arm to the right one. */
  readonly toRight: boolean;
}

export interface WalkerPose {
  x: number;
  z: number;
  heading: number;
  /** Radians of the walk cycle. */
  stride: number;
  /** 0 standing, 1 lying. */
  fall: number;
}

export interface WalkerLook {
  readonly shape: 0 | 1;
  readonly height: number;
  readonly top: number;
  readonly bottom: number;
}

const TOPS = [0xe9e6df, 0x35506e, 0x7a2f33, 0x2f3438, 0x5e7a5a, 0xb98a3c, 0x8c93a0, 0xa65f7a];
const TROUSERS = [0x23272e, 0x3a4354, 0x5a5348, 0x1c1c1f];
const DRESSES = [0x7d3b56, 0x2f5f6e, 0xa8642f, 0x4c4a78, 0x3f6b4a, 0xb23a48];

export interface WalkerSurroundings extends CarSurroundings {
  readonly playerBox: PlayerBox;
  readonly cars: readonly Car[];
  /** True when a wall stands between the two points. */
  isWalled(ax: number, az: number, bx: number, bz: number): boolean;
  /** True on the carriageway of a road with traffic. */
  isOnRoad(x: number, z: number): boolean;
}

export class WalkerSim {
  readonly walkers: Walker[] = [];
  readonly #random: Random;
  readonly #emit: (event: TrafficEvent) => void;
  readonly #pavements: Pavements;
  readonly #point: PathPoint = { x: 0, z: 0, dx: 0, dz: 0 };

  constructor(random: Random, pavements: Pavements, emit: (event: TrafficEvent) => void) {
    this.#random = random;
    this.#pavements = pavements;
    this.#emit = emit;
  }

  /** `share` is the place along the pavement, 0..1. */
  spawn(pavement: Pavement, share: number, around: Pick<WalkerSurroundings, 'isWalled' | 'isOnRoad'>): Walker | null {
    if (this.#isBlocked(pavement, around)) return null;
    const random = this.#random;
    const shape = random() < 0.45 ? 1 : 0;
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const forward = random() < 0.5;
    const walker: Walker = {
      x: 0, z: 0, heading: 0, speed: 0,
      before: { x: 0, z: 0, heading: 0, stride: 0, fall: 0 },
      now: { x: 0, z: 0, heading: 0, stride: random() * 6, fall: 0 },
      look: {
        shape, top: pick(TOPS), bottom: pick(shape === 1 ? DRESSES : TROUSERS),
        height: (shape === 1 ? 0.95 : 1.01) * (0.95 + random() * 0.1) * (random() < 0.1 ? 0.72 : 1),
      },
      pace: 1.05 + random() * 0.55,
      side: (random() - 0.5) * (isFootway(pavement.edge) ? 0.6 : 1.1),
      state: 'walking', path: pavement.path, way: forward ? 1 : -1, s: share * pavement.path.length,
      target: targetOf(pavement, forward),
      crossing: null, cameBy: pavement, timer: 0, waited: 0, offX: 0, offZ: 0, vx: 0, vz: 0, scaredFor: 0, gone: false,
    };
    this.#place(walker, 1);
    Object.assign(walker.before, walker.now);
    this.walkers.push(walker);
    return walker;
  }

  remove(walker: Walker): void {
    walker.gone = true;
    const at = this.walkers.indexOf(walker);
    if (at >= 0) this.walkers.splice(at, 1);
  }

  /** People whom cars have to watch for. */
  obstacles(): Obstacle[] {
    const out: Obstacle[] = [];
    for (const w of this.walkers) {
      const onRoad = w.state === 'crossing' ? !isFootway(w.crossing!.walk.arm.edge) : w.state === 'down' || w.scaredFor > 0;
      if (onRoad) out.push({ x: w.x, z: w.z, radius: w.state === 'down' ? 0.8 : 0.35, vx: w.vx, vz: w.vz });
    }
    return out;
  }

  step(dt: number, around: WalkerSurroundings): void {
    for (const w of [...this.walkers]) {
      Object.assign(w.before, w.now);
      if (w.state === 'down') this.#lie(w, dt);
      else {
        if (this.#fear(w, dt, around)) continue;
        if (w.state === 'waiting') this.#wait(w, dt, around);
        else this.#walk(w, dt, around);
      }
    }
  }

  #walk(w: Walker, dt: number, around: WalkerSurroundings): void {
    const hurry = (w.state === 'crossing' ? CROSS_HURRY : 1) * (1 + 0.25 * around.weather.wetness);
    w.speed = w.pace * hurry;
    w.s += w.speed * dt * w.way;
    this.#settle(w, dt);
    if (w.way > 0 ? w.s >= w.path.length : w.s <= 0) this.#arrive(w, around);
    if (!w.gone) this.#place(w, dt);
  }

  /** At a corner: go on along a road, or cross one. */
  #arrive(w: Walker, around: WalkerSurroundings): void {
    const { node, arm, right } = w.target;
    const arms = walkArms(node);
    const at = arms.indexOf(arm);
    if (at < 0) return this.remove(w);
    const n = arms.length;
    const k = right ? at : (at + n - 1) % n;
    const p = w.path.at(Math.min(w.path.length, Math.max(0, w.s)), this.#point);
    const dx = p.dx * w.way, dz = p.dz * w.way;

    const options: { weight: number; go: () => void }[] = [];
    const along = (out: Arm, onRight: boolean): void => {
      const pavement = this.#pavements.of(out.edge)[out.atStart === onRight ? 1 : 0];
      const back = pavement === w.cameBy || pavement.path === w.path;
      const straight = Math.max(0, dx * out.dx + dz * out.dz);
      options.push({
        weight: this.#isBlocked(pavement, around) ? 0 : back ? 0.001 : 0.5 + 2 * straight,
        go: () => this.#follow(w, pavement, out.atStart),
      });
    };
    const over = (across: Arm, toRight: boolean): void => {
      const rule = n < 2 ? null : crossingRule(across);
      const walk = rule && crosswalkOf(across);
      if (!walk || across === w.cameBy) return;
      // Inside a junction of several nodes a corner can lie on the next road.
      if (around.isOnRoad(walk.ax, walk.az) || around.isOnRoad(walk.bx, walk.bz)) return;
      const free = rule === 'free';
      const straight = Math.max(0, dx * -across.dz * (toRight ? 1 : -1) + dz * across.dx * (toRight ? 1 : -1));
      options.push({
        weight: (free ? 1 : 0.35) * (0.4 + 2 * straight) * (w.state === 'crossing' ? 0.4 : 1),
        go: () => {
          w.crossing = { walk, toRight };
          if (free) return this.#cross(w);
          w.state = 'waiting';
          w.timer = this.#random() * LOOK_EVERY;
          w.waited = 0;
        },
      });
    };
    const next = arms[(k + 1) % n]!;
    along(arms[k]!, true);
    along(next, false);
    over(arms[k]!, false);
    over(next, true);
    const chosen = pickWeighted(options.map((o) => o.weight), this.#random);
    if (chosen < 0) return this.remove(w);
    options[chosen]!.go();
  }

  #follow(w: Walker, pavement: Pavement, fromStart: boolean): void {
    w.state = 'walking';
    w.crossing = null;
    w.cameBy = pavement;
    w.path = pavement.path;
    w.way = fromStart ? 1 : -1;
    w.s = fromStart ? 0 : pavement.path.length;
    w.target = targetOf(pavement, fromStart);
  }

  #wait(w: Walker, dt: number, around: WalkerSurroundings): void {
    w.speed = 0;
    w.vx = w.vz = 0;
    w.waited += dt;
    w.timer -= dt;
    this.#settle(w, dt);
    this.#place(w, dt);
    if (w.timer > 0) return;
    w.timer = LOOK_EVERY;
    const { walk, toRight } = w.crossing!;
    // Turn towards the other side.
    w.heading = headingOf((walk.bx - walk.ax) * (toRight ? 1 : -1), (walk.bz - walk.az) * (toRight ? 1 : -1));
    if (this.#mayCross(w, walk, around)) return this.#cross(w);
    if (w.waited < MAX_WAIT) return;
    w.state = 'walking';
    w.cameBy = walk.arm;
    this.#arrive(w, around);
  }

  #cross(w: Walker): void {
    const { walk, toRight } = w.crossing!;
    const points = [walk.ax, walk.az, walk.bx, walk.bz];
    if (Math.hypot(walk.bx - walk.ax, walk.bz - walk.az) < 0.3) points[2]! += 0.3;
    w.state = 'crossing';
    w.path = new Path(points);
    w.way = toRight ? 1 : -1;
    w.s = toRight ? 0 : w.path.length;
    w.cameBy = walk.arm;
    w.target = { node: walk.arm.node, arm: walk.arm, right: toRight };
  }

  #mayCross(w: Walker, walk: Crosswalk, around: WalkerSurroundings): boolean {
    const { arm } = walk;
    const need = Math.hypot(walk.bx - walk.ax, walk.bz - walk.az) / (w.pace * CROSS_HURRY);
    if (crossingRule(arm) === 'light') {
      let best = arm.node.crossingLight, parallel = 0.7;
      for (const a of arm.node.approaches.values()) {
        const dot = a.arm === arm ? 2 : Math.abs(a.arm.dx * arm.dx + a.arm.dz * arm.dz);
        if (dot <= parallel) continue;
        best = a;
        parallel = dot;
      }
      if (best) {
        const { light, left } = lightAt(best.plan, best.phase, around.time);
        if (light !== 'red' || left < need) return false;
      }
    }
    // Cars must be able to stop at a marked crossing. Elsewhere people wait for a real gap.
    const marked = arm.node.crossing || arm.node.approaches.size > 0;
    const mx = (walk.ax + walk.bx) / 2, mz = (walk.az + walk.bz) / 2;
    const half = Math.hypot(walk.bx - walk.ax, walk.bz - walk.az) / 2;
    const comes = (x: number, z: number, vx: number, vz: number): boolean => {
      const speed = Math.hypot(vx, vz);
      if (speed < 0.5) return Math.hypot(x - mx, z - mz) < 3;
      const dx = mx - x, dz = mz - z;
      const ahead = (dx * vx + dz * vz) / speed, beside = Math.abs(dx * vz - dz * vx) / speed;
      if (ahead < -3 || beside > half + 1) return false;
      return ahead < (marked ? (speed * speed) / 4 + 6 : speed * SAFE_GAP + 4);
    };
    const { player } = around;
    if (comes(player.x, player.z, player.vx, player.vz)) return false;
    return !around.cars.some((c) => {
      if (Math.abs(c.x - mx) > 80 || Math.abs(c.z - mz) > 80) return false;
      return comes(c.x, c.z, Math.sin(c.heading) * c.speed, -Math.cos(c.heading) * c.speed);
    });
  }

  /** Reacts to the player's car: jump aside, get pushed or fall. True after a fall. */
  #fear(w: Walker, dt: number, around: WalkerSurroundings): boolean {
    w.scaredFor = Math.max(0, w.scaredFor - dt);
    const { playerBox: car } = around;
    const dx = w.x - car.x, dz = w.z - car.z;
    if (dx * dx + dz * dz > 40 * 40) return false;
    const speed = Math.hypot(car.vx, car.vz);
    if (boxesTouch({ x: w.x, z: w.z, heading: 0, halfLength: 0.2, halfWidth: 0.2 }, car, speed * dt)) {
      const side = Math.sign(dx * -car.vz + dz * car.vx) || 1;
      if (speed > KNOCK_SPEED) {
        w.state = 'down';
        w.timer = 0;
        w.crossing = null;
        w.vx = car.vx * 0.8 + (-car.vz / speed) * side * 2;
        w.vz = car.vz * 0.8 + (car.vx / speed) * side * 2;
        const thrown = Math.hypot(w.vx, w.vz);
        if (thrown > 11) {
          w.vx *= 11 / thrown;
          w.vz *= 11 / thrown;
        }
        this.#emit({ kind: 'scream', x: w.x, z: w.z, strength: Math.min(1, 0.5 + speed / 30) });
        return true;
      }
      // Out of the box, away from its middle.
      const length = Math.hypot(dx, dz) || 1;
      w.offX += (dx / length) * 2.5 * dt;
      w.offZ += (dz / length) * 2.5 * dt;
      w.scaredFor = 0.5;
      return false;
    }
    if (speed < 4) return false;
    const ahead = (dx * car.vx + dz * car.vz) / speed;
    const beside = (dx * -car.vz + dz * car.vx) / speed;
    if (ahead < 0 || ahead > speed * 1.1 + 2 || Math.abs(beside) > car.halfWidth + 0.9) return false;
    const side = Math.sign(beside) || 1;
    const jx = (-car.vz / speed) * side, jz = (car.vx / speed) * side;
    if (w.scaredFor <= 0) this.#emit({ kind: 'scream', x: w.x, z: w.z, strength: 0.4 });
    w.scaredFor = 1.5;
    if (around.isWalled(w.x, w.z, w.x + jx, w.z + jz)) return false;
    w.offX += jx * 4.2 * dt;
    w.offZ += jz * 4.2 * dt;
    return false;
  }

  /** Comes back to the path after a jump. */
  #settle(w: Walker, dt: number): void {
    const off = Math.hypot(w.offX, w.offZ);
    if (off === 0 || w.scaredFor > 0) return;
    const left = Math.max(0, off - 0.9 * dt) / off;
    w.offX *= left;
    w.offZ *= left;
  }

  #lie(w: Walker, dt: number): void {
    w.timer += dt;
    const speed = Math.hypot(w.vx, w.vz);
    const left = Math.max(0, speed - 7 * dt) / (speed || 1);
    w.vx *= left;
    w.vz *= left;
    w.offX += w.vx * dt;
    w.offZ += w.vz * dt;
    w.x += w.vx * dt;
    w.z += w.vz * dt;
    const rising = w.timer - LIE_TIME;
    w.now.x = w.x;
    w.now.z = w.z;
    w.now.fall = rising > 0 ? Math.max(0, 1 - rising / RISE_TIME) : Math.min(1, w.timer / 0.35);
    if (rising < RISE_TIME) return;
    w.now.fall = 0;
    // Gets up where the fall ended and walks back to the path.
    const { s } = w.path.project(w.x, w.z);
    w.s = s;
    const p = w.path.at(s, this.#point);
    w.offX = w.x - p.x + p.dz * w.way * w.side;
    w.offZ = w.z - p.z - p.dx * w.way * w.side;
    w.vx = w.vz = 0;
    w.state = 'walking';
    w.crossing = null;
  }

  #place(w: Walker, dt: number): void {
    const p = w.path.at(Math.min(w.path.length, Math.max(0, w.s)), this.#point);
    // Everybody keeps to one side, so that people pass each other.
    const x = p.x - p.dz * w.way * w.side + w.offX, z = p.z + p.dx * w.way * w.side + w.offZ;
    // Corners would make people jump sideways, because their side turns with the path.
    const jump = Math.hypot(x - w.x, z - w.z);
    const most = (w.speed + 3.5) * dt;
    const t = jump > most && dt < 0.5 ? most / jump : 1;
    const nx = w.x + (x - w.x) * t, nz = w.z + (z - w.z) * t;
    if (dt < 0.5) {
      w.vx = (nx - w.x) / dt;
      w.vz = (nz - w.z) / dt;
    }
    w.x = nx;
    w.z = nz;
    const moving = Math.hypot(w.vx, w.vz);
    if (w.speed > 0) {
      const wanted = moving > 0.3 && dt < 0.5 ? headingOf(w.vx, w.vz) : headingOf(p.dx * w.way, p.dz * w.way);
      const turn = Math.atan2(Math.sin(wanted - w.heading), Math.cos(wanted - w.heading));
      w.heading += dt < 0.5 ? turn * Math.min(1, dt * 9) : turn;
    }
    w.now.x = w.x;
    w.now.z = w.z;
    w.now.heading += Math.atan2(Math.sin(w.heading - w.now.heading), Math.cos(w.heading - w.now.heading)) * Math.min(1, dt * 12);
    w.now.stride += Math.min(moving, 5) * dt * 4.2;
    w.now.fall = 0;
  }

  #isBlocked(pavement: Pavement, around: Pick<WalkerSurroundings, 'isWalled' | 'isOnRoad'>): boolean {
    if (pavement.blocked === null) {
      const p = pavement.path.points;
      pavement.blocked = false;
      for (let i = 0; i + 3 < p.length && !pavement.blocked; i += 2) {
        pavement.blocked = around.isWalled(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
      }
      // Beside a narrow median, or inside a large junction, the pavement would lie on another road.
      const { path, edge, right } = pavement;
      let onRoad = 0, onMedian = 0, checks = 0;
      for (let s = 0; s <= path.length && onRoad < 2; s += ROAD_CHECK_STEP) {
        const { x, z, dx, dz } = path.at(s, { x: 0, z: 0, dx: 0, dz: 0 });
        checks++;
        if (around.isOnRoad(x, z)) onRoad++;
        // The strip between two carriageways has grass, trees and fences.
        if (edge.road.oneway && !right && MEDIAN_PROBES.some((d) => around.isOnRoad(x + dz * d, z - dx * d))) onMedian++;
      }
      pavement.blocked ||= onRoad > 1 || onMedian > checks / 2;
    }
    return pavement.blocked;
  }
}

/** The corner at the end of a pavement: which arm, and on which side of it, looking away from the node. */
function targetOf({ edge, right }: Pavement, toEnd: boolean): Walker['target'] {
  const arm = toEnd ? edge.end : edge.start;
  return { node: arm.node, arm, right: toEnd ? !right : right };
}
