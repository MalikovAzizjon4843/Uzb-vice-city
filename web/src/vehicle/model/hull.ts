import type { BufferGeometry } from 'three';
import { clamp, curve, mix, steps, union } from './curve';
import type { Detail } from './detail';
import type { CarLook } from './look';
import type { Finish, Point } from './parts';
import { GAP, PAINT, PLASTIC, Skin } from './parts';

/** A point of the outline seen from above, and the direction that looks away from the car there. */
interface Edge {
  readonly x: number;
  readonly f: number;
  readonly nx: number;
  readonly nf: number;
}

const FINE = 480;

/**
 * The painted skin below the windows as a function: `u` runs along the outline from the middle of the front to the middle
 * of the rear, `y` is the height. Everything that lies on the skin asks here where it is.
 */
export class Hull {
  readonly look: CarLook;
  /** Length of half the outline, metres. */
  readonly length: number;
  readonly #outline: readonly Edge[];
  readonly #deck: (f: number) => number;
  readonly #sill: (f: number) => number;
  readonly #side: (v: number) => number;
  readonly #front: (v: number) => number;
  readonly #rear: (v: number) => number;

  constructor(look: CarLook) {
    this.look = look;
    this.#deck = curve(look.deck);
    this.#sill = curve(look.sill);
    this.#side = curve(look.side);
    this.#front = curve(look.front);
    this.#rear = curve(look.rear);
    const { points, length } = outlineOf(look);
    this.#outline = points;
    this.length = length;
  }

  /** `u` in metres from the middle of the front. */
  edge(u: number): Edge {
    const at = (clamp(u, 0, this.length) / this.length) * FINE;
    const i = Math.min(FINE - 1, Math.floor(at)), t = at - i;
    const a = this.#outline[i]!, b = this.#outline[i + 1]!;
    return { x: mix(a.x, b.x, t), f: mix(a.f, b.f, t), nx: mix(a.nx, b.nx, t), nf: mix(a.nf, b.nf, t) };
  }

  /** Where the outline passes a place along the car. */
  along(f: number): number {
    let low = 0, high = this.length;
    for (let k = 0; k < 30; k++) {
      const middle = (low + high) / 2;
      if (this.edge(middle).f > f) low = middle;
      else high = middle;
    }
    return low;
  }

  low(e: Edge): number {
    return this.#sill(e.f);
  }

  high(e: Edge): number {
    return this.#deck(e.f) - this.look.crown;
  }

  /** On the right side. */
  wall(u: number, y: number, lift = 0): Point {
    const e = this.edge(u);
    const low = this.low(e);
    return this.#push(e, y, (y - low) / (this.high(e) - low), lift);
  }

  #push(e: Edge, y: number, v: number, lift: number): Point {
    const { flare, wheel } = this.look;
    const near = Math.max(...[1, -1].map((s) => Math.exp(-(((e.f - s * wheel.halfWheelbase) / 0.5) ** 2))));
    const side = this.#side(v) - flare * (1 - near * (1 - 0.5 * clamp(v, 0, 1)));
    const end = e.nf > 0 ? this.#front(v) : this.#rear(v);
    const d = mix(side, end, e.nf * e.nf) + lift;
    return [e.x + e.nx * d, y, -(e.f + e.nf * d)];
  }

  /** From the upper edge of the wall (0) to the middle of the car (1). */
  top(u: number, k: number): Point {
    const { shape, crown, ridge, wheel, plan } = this.look;
    const e = this.edge(u);
    const [x0, , z0] = this.#push(e, 0, 1, 0);
    const l = shape.halfLength;
    const f0 = -z0;
    const f = mix(f0, clamp(f0, -l + plan.rear[1] + 0.45, l - plan.front[1] - 0.45), k);
    const x = x0 * (1 - k);
    // A flat middle that rolls over into the wall.
    const round = (1 - (1 - k) ** 4) ** 0.25;
    const r = 1 - k;
    const over = (axle: number, height: number, wide: number): number =>
      height * Math.exp(-(((r - 0.84) / 0.13) ** 2)) * Math.exp(-(((f - axle) / wide) ** 2)) * round;
    const raised = over(wheel.halfWheelbase, ridge[0], 0.75) + over(-wheel.halfWheelbase, ridge[1], 0.6);
    // The skin lies a little behind the outline, whose height counts.
    return [x, this.#deck(f + (e.f - f0) * (1 - k)) - crown + crown * round + raised, -f];
  }

  /** Height of the skin on the middle line. */
  deck(f: number): number {
    return this.#deck(f);
  }

  /** On the side of the car. */
  side(f: number, y: number, lift = 0): Point {
    return this.wall(this.along(f), y, lift);
  }

  arch(): { readonly radius: number; readonly y: number; readonly axles: readonly [number, number] } {
    const { wheel, arch } = this.look;
    return { radius: wheel.radius + arch.gap, y: wheel.radius, axles: [wheel.halfWheelbase, -wheel.halfWheelbase] };
  }

  /** Metres from the closest wheel arch, negative inside it. */
  clearOfArches(f: number, y: number): number {
    const { radius, y: axle, axles } = this.arch();
    return Math.min(...axles.map((a) => Math.hypot(f - a, y - axle))) - radius;
  }
}

function outlineOf({ shape, plan }: CarLook): { points: Edge[]; length: number } {
  const { halfWidth: w, halfLength: l } = shape;
  const raw: [number, number][] = [];
  const corner = ([across, along]: readonly [number, number], end: 1 | -1): [number, number][] =>
    steps(0, Math.PI / 2, 40).map((a) => [
      w - across + across * Math.sin(a) ** 0.85,
      end * (l - along + along * Math.cos(a) ** 0.85),
    ]);
  raw.push(...steps(0, w - plan.front[0], 40).map((x): [number, number] => [x, l]), ...corner(plan.front, 1));
  raw.push(...corner(plan.rear, -1).reverse(), ...steps(w - plan.rear[0], 0, 40).map((x): [number, number] => [x, -l]));
  const bent = raw.map(([x, f]): [number, number] => {
    const end = f > 0 ? 0 : 1;
    const t = Math.abs(f) / l;
    const bow = plan.bow[end]! * (x / w) ** 2 * clamp((t - 0.7) / 0.3, 0, 1);
    return [x * (1 - plan.taper[end]! * t ** 3), f - Math.sign(f) * bow];
  });
  // Even steps, so that a share of the length is easy to find.
  const lengths = [0];
  for (let i = 1; i < bent.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(bent[i]![0] - bent[i - 1]![0], bent[i]![1] - bent[i - 1]![1]));
  const length = lengths.at(-1)!;
  let i = 1;
  const even = steps(0, length, FINE).map((s): [number, number] => {
    while (i < bent.length - 1 && lengths[i]! < s) i++;
    const t = (s - lengths[i - 1]!) / (lengths[i]! - lengths[i - 1]! || 1);
    return [mix(bent[i - 1]![0], bent[i]![0], t), mix(bent[i - 1]![1], bent[i]![1], t)];
  });
  const REACH = 5;
  const points = even.map(([x, f], k): Edge => {
    // Beyond the middle the other half of the car goes on.
    const near = (j: number): [number, number] => {
      if (j < 0) return [-even[-j]![0], even[-j]![1]];
      return j > FINE ? [-even[2 * FINE - j]![0], even[2 * FINE - j]![1]] : even[j]!;
    };
    const a = near(k - REACH), b = near(k + REACH);
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { x, f, nx: -(b[1] - a[1]) / n, nf: (b[0] - a[0]) / n };
  });
  return { points, length };
}

/** The skin, the wheel arches and what closes the car from below. `inside` tells where the cabin is. */
export function hullParts(hull: Hull, detail: Detail, inside: (x: number, f: number) => number): BufferGeometry[] {
  const { look } = hull;
  const { shape } = look;
  const skin = new Skin();
  const u = union(0.012, steps(0, hull.length, detail.columns), detail.columns > 30 ? cornersOf(hull) : []);
  const v = detail.level > 0 ? union(detail.level > 1 ? 0.015 : 0.09, steps(0, 1, detail.rows), [look.side, look.front, look.rear].flatMap((k) => k.map(([at]) => at))) : steps(0, 1, detail.rows);
  skin.grid(u.length - 1, v.length - 1, (i, j) => {
    const e = hull.edge(u[i]!);
    return hull.wall(u[i]!, mix(hull.low(e), hull.high(e), v[j]!));
  });
  if (detail.arches) skin.cut(([x, y, z]) => (x < shape.halfWidth - 0.45 ? 1 : hull.clearOfArches(-z, y)));
  const k = detail.top;
  const roofless = new Skin();
  roofless.grid(u.length - 1, k.length - 1, (i, j) => hull.top(u[i]!, k[j]!));
  roofless.cut(([x, , z]) => inside(x, -z));

  const parts = [...skin.mirror().finish(PAINT, detail.crease), ...roofless.mirror().finish(PAINT, detail.crease)];
  if (detail.arches) parts.push(...arches(hull, detail));
  parts.push(...underside(hull));
  return parts;
}

function cornersOf(hull: Hull): number[] {
  const { shape, plan } = hull.look;
  const front = hull.along(shape.halfLength - plan.front[1]), rear = hull.along(-shape.halfLength + plan.rear[1]);
  return [...steps(front - plan.front[0] * 1.3, front, 8), ...steps(rear, rear + plan.rear[0] * 1.3, 8)].filter((v) => v > 0 && v < hull.length);
}

function arches(hull: Hull, detail: Detail): BufferGeometry[] {
  const { arch } = hull.look;
  const { radius, y: axleY, axles } = hull.arch();
  const lip = new Skin(), liner = new Skin();
  const n = detail.level > 1 ? 28 : 9;
  const wide = arch.plastic ? 0.075 : 0.03;
  const out = arch.plastic ? 0.028 : 0.014;
  for (const axle of axles) {
    // From the sill in front of the wheel over the top to the sill behind it.
    const start = Math.asin(clamp((hull.low(hull.edge(hull.along(axle + radius))) - axleY) / radius, -0.9, 0.9));
    const end = Math.PI - Math.asin(clamp((hull.low(hull.edge(hull.along(axle - radius))) - axleY) / radius, -0.9, 0.9));
    const a = steps(start, end, n);
    const at = (i: number, r: number, lift: number, inwards = 0): Point => {
      const [x, y, z] = hull.side(axle + Math.cos(a[i]!) * r, axleY + Math.sin(a[i]!) * r, lift);
      return [x - inwards, y, z];
    };
    const rings: ((i: number) => Point)[] = [
      (i) => at(i, radius - 0.004, -0.05),
      (i) => at(i, radius - 0.004, out),
      (i) => at(i, radius + wide * 0.6, out),
      (i) => at(i, radius + wide, -0.004),
    ];
    lip.grid(n, rings.length - 1, (i, j) => rings[j]!(i));
    liner.grid(n, 1, (i, j) => {
      const [x, y, z] = at(i, radius - 0.003, 0, j === 0 ? 0.42 : 0.02);
      // Not through a low bonnet.
      return [x, Math.min(y, hull.deck(-z) - hull.look.crown - 0.012), z];
    });
  }
  return [...lip.mirror().finish(arch.plastic ? PLASTIC : PAINT, 0.6), ...liner.mirror().finish(GAP)];
}

/** A dark tray, so that nobody looks through the car. */
function underside(hull: Hull): BufferGeometry[] {
  const { shape } = hull.look;
  const { halfWidth: w, halfLength: l } = shape;
  const tray = new Skin();
  const f = steps(-l + 0.1, l - 0.1, 8);
  const half = w - 0.36;
  const y = (i: number): number => hull.low(hull.edge(hull.along(f[i]!))) + 0.02;
  // Bottom, then the walls inside the arches.
  tray.grid(8, 1, (i, j) => [j === 0 ? 0 : w - 0.1, y(8 - i), -f[8 - i]!]);
  const walled = new Skin();
  for (const axle of hull.arch().axles) {
    const r = hull.arch().radius + 0.02;
    walled.grid(1, 1, (i, j) => [half, j === 0 ? y(4) : shape.shoulder - 0.12, -(axle + (i === 0 ? r : -r))]);
  }
  tray.cut(([x, , z]) => (x < half ? 1 : Math.min(...hull.arch().axles.map((a) => Math.abs(-z - a))) - hull.arch().radius));
  return [...tray.mirror().finish(GAP), ...walled.mirror().finish(GAP)];
}

/** A thin dark or shiny strip on the side of the car through points [f, y]. It leaves out the wheel arches. */
export function sideLine(hull: Hull, points: Knots2, width: number, finish: Finish, lift = 0.0025): BufferGeometry[] {
  const skin = new Skin();
  const fine: [number, number][] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.12));
    fine.push(...steps(0, 1, n).slice(i === 0 ? 0 : 1).map((t): [number, number] => [mix(a[0], b[0], t), mix(a[1], b[1], t)]));
  }
  for (let i = 0; i + 1 < fine.length; i++) {
    const [a, b] = [fine[i]!, fine[i + 1]!];
    if (hull.clearOfArches(...a) < 0.05 || hull.clearOfArches(...b) < 0.05) continue;
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const df = (-(b[1] - a[1]) / n) * (width / 2), dy = ((b[0] - a[0]) / n) * (width / 2);
    const at = ([f, y]: readonly [number, number], s: 1 | -1): Point => hull.side(f + df * s, y + dy * s, lift);
    // Seen from outside the front is on the right.
    skin.quad(at(a, -1), at(b, -1), at(b, 1), at(a, 1));
  }
  return skin.mirror().finish({ ...finish, layer: 1 });
}

type Knots2 = readonly (readonly [f: number, y: number])[];
