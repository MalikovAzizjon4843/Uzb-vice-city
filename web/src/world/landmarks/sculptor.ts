import type { Rgb } from '../build/meshWriter';
import { MeshWriter } from '../build/meshWriter';
import type { MeshData } from '../build/payload';
import { LAYER_SIZE, Layer, RIBS } from './layers';

/**
 * Tools for models of famous buildings. A model has its front at z = 0, looking towards -Z, with +X on its right-hand side.
 * Everything goes into one mesh. detail: place on the tile, layer, kind of lamp.
 */

export const WHITE: Rgb = 0xffffff;

/** Lamps that light a building at night: orange ones, white ones, or white ones close to the wall that draw beams on it. */
export const Lamp = { Sodium: 0, White: 1, Beams: 2 } as const;
export type Lamp = (typeof Lamp)[keyof typeof Lamp];

/** A block that cars hit and cameras stop at. */
export interface Solid {
  /** x, z pairs, counter-clockwise seen from above. */
  readonly ring: readonly number[];
  readonly bottom: number;
  readonly top: number;
}

export interface Skin {
  readonly layer: Layer;
  readonly tint?: Rgb;
  /** Light of its own at night, 0 to 1. By default the floodlight at that height. */
  readonly glow?: number | ((y: number) => number);
  /** What kind of lamps give this light. By default those of the model. */
  readonly lamp?: Lamp;
  /** The tile lies on its side: its length runs up. */
  readonly upright?: boolean;
  /** How often the tile repeats along and up. By default whole tiles of about their own size. */
  readonly repeat?: readonly [number, number];
  /** Tiles along the wall before this piece, so that no two bays get the same number. */
  readonly from?: number;
}

/** A pointed arch around `middle`, with its feet on the lower edge of the wall. */
export interface Arch {
  readonly middle: number;
  readonly half: number;
  /** Where the curve begins, and its tip. */
  readonly spring: number;
  readonly top: number;
}

/** One step of a turned shape: height, radius, and what covers the way up to it. */
export type Step = readonly [y: number, radius: number, skin?: Skin];

/** How far the two circles of a pointed arch stand apart, in half widths. */
const POINTED = 0.32;

/** Height of a pointed arch, 0 at its feet and 1 at its tip. `s` is the distance from the middle, 0 to 1. */
export function archAt(s: number): number {
  const at = (v: number): number => Math.sqrt(Math.max(0, (1 + POINTED) ** 2 - (v + POINTED) ** 2));
  return at(Math.min(1, Math.abs(s))) / at(0);
}

/** Points of an arch from its left foot over the tip to the right one, as seen from outside. */
export function archCurve({ middle, half, spring, top }: Arch, segments: number): [s: number, y: number][] {
  return Array.from({ length: segments + 1 }, (_, i) => {
    // Closer together at the feet, where it is steep.
    const s = -Math.cos((i / segments) * Math.PI);
    return [middle + s * half, spring + archAt(s) * (top - spring)];
  });
}

export class Sculptor {
  readonly #out = new MeshWriter(true);
  readonly solids: Solid[] = [];
  readonly isFar: boolean;
  /** Floodlight at a height. */
  flood: (y: number) => number = () => 0;
  lamp: Lamp = Lamp.Sodium;
  #x = 0;
  #z = 0;
  #cos = 1;
  #sin = 0;

  constructor(isFar: boolean) {
    this.isFar = isFar;
  }

  /** Puts everything that follows at a place, with its front turned to a compass heading in radians. */
  moveTo(x: number, z: number, heading: number): void {
    this.#x = x;
    this.#z = z;
    this.#cos = Math.cos(heading);
    this.#sin = Math.sin(heading);
  }

  /** Moves the place along the front. */
  shift(x: number): void {
    this.#x += x * this.#cos;
    this.#z += x * this.#sin;
  }

  get triangles(): number {
    return this.#out.triangleCount;
  }

  finish(): MeshData | null {
    return this.#out.finish();
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, skin: Skin): number {
    const c = this.#cos, s = this.#sin;
    const light = typeof skin.glow === 'function' ? skin.glow(y) : (skin.glow ?? this.flood(y));
    const glow = Math.round(255 * Math.min(1, Math.max(0, light)));
    return this.#out.vertex(
      this.#x + x * c - z * s, y, this.#z + x * s + z * c, nx * c - nz * s, ny, nx * s + nz * c,
      skin.tint ?? WHITE, [u, v, skin.layer, skin.lamp ?? this.lamp], glow,
    );
  }

  /** Counter-clockwise seen from the front. */
  quad(a: number, b: number, c: number, d: number): void {
    this.#out.quad(a, b, c, d);
  }

  /** Any flat four corners, counter-clockwise from the lower left one as seen from the front. */
  patch(p: readonly (readonly [number, number, number])[], skin: Skin, normal?: readonly [number, number, number]): void {
    const a = p[0]!, b = p[1]!, d = p[3]!;
    const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], v = [d[0]! - a[0]!, d[1]! - a[1]!, d[2]! - a[2]!];
    let n: readonly number[] = normal ?? [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const length = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    n = [n[0]! / length, n[1]! / length, n[2]! / length];
    const [ru, rv] = repeats(Math.hypot(u[0]!, u[1]!, u[2]!), Math.hypot(v[0]!, v[1]!, v[2]!), skin);
    const at = (i: number, s: number, t: number): number => {
      const [x, y, z] = p[i]!;
      return this.vertex(x, y, z, n[0]!, n[1]!, n[2]!, ...onTile(s, t, ru, rv, skin), skin);
    };
    this.quad(at(0, 0, 0), at(1, 1, 0), at(2, 1, 1), at(3, 0, 1));
  }

  /** The outside of a wall from (ax, az) to (bx, bz), left to right as seen from outside. */
  wall(ax: number, az: number, bx: number, bz: number): Face {
    return new Face(this, ax, az, bx, bz);
  }

  /** Four walls and a lid. The front is the side of -Z. */
  box(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, skins: { readonly walls: Skin; readonly lid?: Skin }): void {
    for (const [ax, az, bx, bz] of [[x1, z0, x0, z0], [x0, z0, x0, z1], [x0, z1, x1, z1], [x1, z1, x1, z0]] as const) {
      this.wall(ax, az, bx, bz).rect(0, y0, Infinity, y1, skins.walls);
    }
    this.lid([x0, z0, x0, z1, x1, z1, x1, z0], y1, skins.lid ?? skins.walls);
  }

  /** A flat roof over a convex outline that is counter-clockwise from above. */
  lid(ring: readonly number[], y: number, skin: Skin): void {
    const [w, h] = LAYER_SIZE[skin.layer];
    const at = (i: number): number => this.vertex(ring[i * 2]!, y, ring[i * 2 + 1]!, 0, 1, 0, ring[i * 2]! / w, ring[i * 2 + 1]! / h, skin);
    const all = Array.from({ length: ring.length / 2 }, (_, i) => at(i));
    for (let i = 1; i + 1 < all.length; i++) this.#out.triangle(all[0]!, all[i]!, all[i + 1]!);
  }

  /** Turned around an upright axis, from the bottom up. `ribs` waves the radius of every step whose skin is a rib. */
  turned(x: number, z: number, steps: readonly Step[], segments: number, ribs = 0): void {
    for (let i = 1; i < steps.length; i++) {
      const [y0, r0] = steps[i - 1]!, [y1, r1, skin = { layer: Layer.Plain }] = steps[i]!;
      const height = Math.hypot(y1 - y0, r1 - r0);
      if (height < 1e-6) continue;
      const [ru, rv] = repeats(2 * Math.PI * Math.max(r0, r1), height, skin);
      const isRib = RIBS.has(skin.layer) && ribs > 0;
      const slope = (k: number): number => {
        // Smooth over neighbours of the same skin, sharp at every other edge.
        const [yb, rb] = steps[k - 1]!, [yt, rt] = steps[k]!;
        return Math.atan2(rb - rt, yt - yb);
      };
      const same = (k: number): boolean => k >= 1 && k < steps.length && steps[k]![2]?.layer === skin.layer;
      const lean0 = same(i - 1) ? (slope(i) + slope(i - 1)) / 2 : slope(i);
      const lean1 = same(i + 1) ? (slope(i) + slope(i + 1)) / 2 : slope(i);
      const v0 = isRib ? partOf(steps, i - 1) : 0, v1 = isRib ? partOf(steps, i) : rv;
      const row = (y: number, r: number, lean: number, v: number): number[] =>
        Array.from({ length: segments + 1 }, (_, k) => {
          const turn = (k / segments) * Math.PI * 2;
          const wave = isRib ? 1 + 0.045 * (Math.abs(Math.sin((turn * ribs) / 2)) - 0.6) : 1;
          const nx = Math.sin(turn), nz = Math.cos(turn);
          const u = isRib ? (k / segments) * ribs : (k / segments) * Math.max(1, Math.round(ru));
          const at = skin.upright ? ([v, u] as const) : ([u, v] as const);
          return this.vertex(x + nx * r * wave, y, z + nz * r * wave, nx * Math.cos(lean), Math.sin(lean), nz * Math.cos(lean), ...at, skin);
        });
      const below = row(y0, r0, lean0, v0), above = row(y1, r1, lean1, v1);
      for (let k = 0; k < segments; k++) {
        if (r1 < 1e-3) this.#out.triangle(below[k]!, below[k + 1]!, above[k]!);
        else if (r0 < 1e-3) this.#out.triangle(below[k]!, above[k + 1]!, above[k]!);
        else this.quad(below[k]!, below[k + 1]!, above[k + 1]!, above[k]!);
      }
    }
  }

  solid(ring: readonly number[], bottom: number, top: number): void {
    const world: number[] = [];
    for (let i = 0; i < ring.length; i += 2) {
      const x = ring[i]!, z = ring[i + 1]!;
      world.push(this.#x + x * this.#cos - z * this.#sin, this.#z + x * this.#sin + z * this.#cos);
    }
    this.solids.push({ ring: world, bottom, top });
  }

  solidBox(x0: number, x1: number, z0: number, z1: number, bottom: number, top: number): void {
    this.solid([x0, z0, x0, z1, x1, z1, x1, z0], bottom, top);
  }

  solidPost(x: number, z: number, radius: number, top: number): void {
    this.solid(Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4).flatMap((a) => [x + Math.sin(a) * radius, z + Math.cos(a) * radius]), 0, top);
  }
}

const isRib = (step: Step | undefined): boolean => RIBS.has(step?.[2]?.layer ?? Layer.Plain);

/** Height of a step within all steps that are ribs, 0 to 1. */
function partOf(steps: readonly Step[], i: number): number {
  const ribs = steps.flatMap(([y], k) => (isRib(steps[k]) || isRib(steps[k + 1]) ? [y] : []));
  const low = Math.min(...ribs), high = Math.max(...ribs);
  return 0.01 + (0.98 * (steps[i]![0] - low)) / (high - low);
}

function repeats(along: number, up: number, { layer, upright, repeat }: Skin): readonly [number, number] {
  if (repeat) return repeat;
  const [w, h] = LAYER_SIZE[layer];
  const whole = (v: number, size: number): number => Math.max(1, Math.round(v / size));
  return upright ? [whole(along, h), whole(up, w)] : [whole(along, w), whole(up, h)];
}

function onTile(s: number, t: number, ru: number, rv: number, { upright, from = 0 }: Skin): readonly [number, number] {
  return upright ? [t * rv, 1 - s * ru] : [from + s * ru, t * rv];
}

/** An upright wall. `s` runs from its left end to the right as seen from outside, `out` is metres in front of it. */
export class Face {
  readonly length: number;
  readonly #to: Sculptor;
  readonly #ax: number;
  readonly #az: number;
  readonly #dx: number;
  readonly #dz: number;

  constructor(to: Sculptor, ax: number, az: number, bx: number, bz: number) {
    this.#to = to;
    this.length = Math.hypot(bx - ax, bz - az);
    this.#ax = ax;
    this.#az = az;
    this.#dx = (bx - ax) / this.length;
    this.#dz = (bz - az) / this.length;
  }

  at(s: number, y: number, out = 0): [number, number, number] {
    return [this.#ax + this.#dx * s - this.#dz * out, y, this.#az + this.#dz * s + this.#dx * out];
  }

  rect(s0: number, y0: number, s1: number, y1: number, skin: Skin, out = 0): void {
    const end = Math.min(s1, this.length);
    if (end - s0 < 1e-3 || y1 - y0 < 1e-3) return;
    this.#to.patch([this.at(s0, y0, out), this.at(end, y0, out), this.at(end, y1, out), this.at(s0, y1, out)], skin);
  }

  /** A slab that stands out of the wall from `back` to `out`: its front and its four edges. */
  slab(s0: number, y0: number, s1: number, y1: number, back: number, out: number, skin: Skin, edge: Skin = skin): void {
    const p = (s: number, y: number, o: number): [number, number, number] => this.at(s, y, o);
    this.rect(s0, y0, s1, y1, skin, out);
    this.#to.patch([p(s0, y0, back), p(s0, y0, out), p(s0, y1, out), p(s0, y1, back)], edge);
    this.#to.patch([p(s1, y0, out), p(s1, y0, back), p(s1, y1, back), p(s1, y1, out)], edge);
    this.#to.patch([p(s0, y1, out), p(s1, y1, out), p(s1, y1, back), p(s0, y1, back)], edge);
    if (y0 > 0.05) this.#to.patch([p(s0, y0, back), p(s1, y0, back), p(s1, y0, out), p(s0, y0, out)], edge);
  }

  /** Bands around the left, upper and right side of an area, from the outside in. Returns what is left inside. */
  frame(s0: number, y0: number, s1: number, y1: number, bands: readonly (readonly [width: number, skin: Skin])[], out = 0): [number, number, number, number] {
    for (const [w, skin] of bands) {
      this.rect(s0, y1 - w, s1, y1, skin, out);
      this.rect(s0, y0, s0 + w, y1 - w, { ...skin, upright: true }, out);
      this.rect(s1 - w, y0, s1, y1 - w, { ...skin, upright: true }, out);
      s0 += w;
      s1 -= w;
      y1 -= w;
    }
    return [s0, y0, s1, y1];
  }

  /** A wall with an opening. */
  around(s0: number, y0: number, s1: number, y1: number, arch: Arch, skin: Skin, segments: number, out = 0): void {
    const [ru, rv] = repeats(s1 - s0, y1 - y0, skin);
    const at = (s: number, y: number): number => {
      const [x, , z] = this.at(s, y, out);
      return this.#to.vertex(x, y, z, -this.#dz, 0, this.#dx, ...onTile((s - s0) / (s1 - s0), (y - y0) / (y1 - y0), ru, rv, skin), skin);
    };
    const left = arch.middle - arch.half, right = arch.middle + arch.half;
    if (left - s0 > 1e-3) this.#to.quad(at(s0, y0), at(left, y0), at(left, y1), at(s0, y1));
    if (s1 - right > 1e-3) this.#to.quad(at(right, y0), at(s1, y0), at(s1, y1), at(right, y1));
    const curve = archCurve(arch, segments);
    let below = at(...curve[0]!), above = at(curve[0]![0], y1);
    for (let i = 1; i < curve.length; i++) {
      const [s, y] = curve[i]!;
      const nextBelow = at(s, y), nextAbove = at(s, y1);
      this.#to.quad(below, nextBelow, nextAbove, above);
      below = nextBelow;
      above = nextAbove;
    }
  }

  /** The area of an arch, for the back of a niche. */
  filled(arch: Arch, y0: number, skin: Skin, segments: number, out = 0): void {
    const { middle, half, top } = arch;
    const [ru, rv] = repeats(2 * half, top - y0, skin);
    const at = (s: number, y: number): number => {
      const [x, , z] = this.at(s, y, out);
      return this.#to.vertex(x, y, z, -this.#dz, 0, this.#dx, ...onTile((s - middle + half) / (2 * half), (y - y0) / (top - y0), ru, rv, skin), skin);
    };
    const curve = archCurve(arch, segments);
    let low = at(curve[0]![0], y0), high = at(...curve[0]!);
    for (let i = 1; i < curve.length; i++) {
      const [s, y] = curve[i]!;
      const nextLow = at(s, y0), nextHigh = at(s, y);
      this.#to.quad(low, nextLow, nextHigh, high);
      low = nextLow;
      high = nextHigh;
    }
  }

  /**
   * The inside of a niche: from an arch at `out` to another one further back. Its sides wear the first skin, what is above
   * the feet of the curve the second.
   */
  funnel(front: Arch, frontOut: number, back: Arch, backOut: number, y0: number, sides: Skin, vault: Skin, segments: number): void {
    const a: [number, number][] = [[front.middle - front.half, y0], ...archCurve(front, segments), [front.middle + front.half, y0]];
    const b: [number, number][] = [[back.middle - back.half, y0], ...archCurve(back, segments), [back.middle + back.half, y0]];
    const deep = Math.abs(frontOut - backOut);
    let run = 0;
    for (let i = 1; i < a.length; i++) {
      const [s0, h0] = a[i - 1]!, [s1, h1] = a[i]!, [t0, k0] = b[i - 1]!, [t1, k1] = b[i]!;
      const isSide = i === 1 || i === a.length - 1;
      const skin = isSide ? sides : vault;
      const size = LAYER_SIZE[skin.layer];
      const step = Math.hypot(s1 - s0, h1 - h0) / size[0];
      // Seen from inside the niche the way over the arch goes clockwise.
      const repeat: readonly [number, number] = isSide
        ? [Math.max(1, Math.round(deep / size[0])), Math.max(1, Math.round((front.spring - y0) / size[1]))]
        : [step, Math.max(1, Math.round(deep / size[1]))];
      if (isSide) {
        const isLeft = i === 1;
        const corners = isLeft
          ? [this.at(s0, h0, frontOut), this.at(t0, k0, backOut), this.at(t1, k1, backOut), this.at(s1, h1, frontOut)]
          : [this.at(t1, k1, backOut), this.at(s1, h1, frontOut), this.at(s0, h0, frontOut), this.at(t0, k0, backOut)];
        this.#to.patch(corners, { ...skin, repeat });
        continue;
      }
      const corners = [this.at(s0, h0, frontOut), this.at(t0, k0, backOut), this.at(t1, k1, backOut), this.at(s1, h1, frontOut)] as const;
      const n = normalOf(corners[0], corners[1], corners[2], corners[3]);
      const put = (i2: number, u: number, v: number): number => this.#to.vertex(...corners[i2]!, ...n, u, v, skin);
      this.#to.quad(put(0, run, 0), put(1, run, repeat[1]), put(2, run + step, repeat[1]), put(3, run + step, 0));
      run += step;
    }
  }
}

function normalOf(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]): [number, number, number] {
  // Diagonals, so that a side of no length does no harm.
  const u = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!], v = [d[0]! - b[0]!, d[1]! - b[1]!, d[2]! - b[2]!];
  const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  const length = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
  return [n[0]! / length, n[1]! / length, n[2]! / length];
}
