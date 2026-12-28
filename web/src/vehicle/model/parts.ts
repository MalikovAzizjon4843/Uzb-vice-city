import { BufferAttribute, BufferGeometry, Color } from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

/** What the shader does with a piece of a car. The lamps have a brightness each. */
export const Part = { Plain: 0, Paint: 1, Head: 2, Tail: 3, Brake: 4, Reverse: 5, Left: 6, Right: 7, Wheel: 8, Plate: 9 } as const;
export type Part = (typeof Part)[keyof typeof Part];

/** Added to the number of the part for each layer above the skin. */
export const LAYER = 0.125;

export interface Finish {
  /** sRGB. Paint takes the colour of the car instead. */
  readonly color: number;
  readonly rough: number;
  readonly metal: number;
  readonly part?: Part;
  /** Lies on the skin of the car, 1 to 3: the shader keeps lower layers and the skin from showing through. */
  readonly layer?: 1 | 2 | 3;
}

export const PAINT: Finish = { color: 0xffffff, rough: 0.5, metal: 0.12, part: Part.Paint };
export const PLASTIC: Finish = { color: 0x1a1c1f, rough: 0.75, metal: 0 };
export const GLOSS: Finish = { color: 0x0b0c0e, rough: 0.12, metal: 0 };
export const GAP: Finish = { color: 0x050506, rough: 1, metal: 0 };
export const RUBBER: Finish = { color: 0x141518, rough: 0.92, metal: 0 };
export const CHROME: Finish = { color: 0xd4d8dc, rough: 0.16, metal: 1 };
export const ALLOY: Finish = { color: 0xb4b9bf, rough: 0.3, metal: 0.9 };
export const DARK_ALLOY: Finish = { color: 0x3a3d42, rough: 0.35, metal: 0.8 };
export const DARK_GLASS: Finish = { color: 0x10171d, rough: 0.06, metal: 0.1 };

export type Point = readonly [x: number, y: number, z: number];

/** Triangles without colours. Points that coincide are joined when it becomes a part. */
export class Skin {
  readonly #points: number[] = [];

  triangle(a: Point, b: Point, c: Point): void {
    this.#points.push(...a, ...b, ...c);
  }

  /** Corners counter-clockwise as seen from outside. */
  quad(a: Point, b: Point, c: Point, d: Point): void {
    // Cut along the shorter diagonal.
    if (distance(a, c) <= distance(b, d)) {
      this.triangle(a, b, c);
      this.triangle(a, c, d);
    } else {
      this.triangle(a, b, d);
      this.triangle(b, c, d);
    }
  }

  /** `at(i, j)` with i to the left and j up, seen from outside: on the right side of a car i goes to the rear. */
  grid(columns: number, rows: number, at: (i: number, j: number) => Point): void {
    let below = Array.from({ length: columns + 1 }, (_, i) => at(i, 0));
    for (let j = 1; j <= rows; j++) {
      const above = Array.from({ length: columns + 1 }, (_, i) => at(i, j));
      for (let i = 0; i < columns; i++) this.quad(below[i + 1]!, below[i]!, above[i]!, above[i + 1]!);
      below = above;
    }
  }

  /** Adds the same on the other side of the car. */
  mirror(): this {
    const p = this.#points;
    for (let i = 0, end = p.length; i < end; i += 9) {
      const corner = (k: number): Point => [-p[i + k]!, p[i + k + 1]!, p[i + k + 2]!];
      this.triangle(corner(0), corner(6), corner(3));
    }
    return this;
  }

  /** Cuts away everything where `keep` is negative. It should be close to a distance in metres. */
  cut(keep: (p: Point) => number): this {
    const old = this.#points.splice(0);
    for (let i = 0; i < old.length; i += 9) {
      const corners = [0, 3, 6].map((k): Point => [old[i + k]!, old[i + k + 1]!, old[i + k + 2]!]);
      const values = corners.map(keep);
      if (values.every((v) => v >= 0)) {
        this.triangle(corners[0]!, corners[1]!, corners[2]!);
        continue;
      }
      const left: Point[] = [];
      for (let k = 0; k < 3; k++) {
        const a = corners[k]!, b = corners[(k + 1) % 3]!, va = values[k]!, vb = values[(k + 1) % 3]!;
        if (va >= 0) left.push(a);
        if (va >= 0 === vb >= 0) continue;
        // The same point for both triangles at this edge, whichever way they go.
        const [p, q, vp, vq] = va < vb ? [a, b, va, vb] : [b, a, vb, va];
        const t = vp / (vp - vq);
        left.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
      }
      for (let k = 2; k < left.length; k++) this.triangle(left[0]!, left[k - 1]!, left[k]!);
    }
    return this;
  }

  /** `crease` is the angle in radians from which an edge stays sharp. */
  finish(finish: Finish, crease = 0.7): BufferGeometry[] {
    if (this.#points.length === 0) return [];
    const raw = new BufferGeometry();
    raw.setAttribute('position', new BufferAttribute(new Float32Array(this.#points), 3));
    return [part(toCreasedNormals(raw, crease), finish)];
  }
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Gives a finished shape its colour and surface. Takes over the geometry. */
export function part(geometry: BufferGeometry, { color, rough, metal, part: id = Part.Plain, layer }: Finish): BufferGeometry {
  geometry.deleteAttribute('uv');
  const g = geometry.index ? geometry : mergeVertices(geometry, 1e-5);
  if (g !== geometry) geometry.dispose();
  const count = g.getAttribute('position').count;
  const c = new Color(color);
  const colors = new Float32Array(count * 3), finish = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors.set([c.r, c.g, c.b], i * 3);
    finish.set([rough, metal, id + (layer ?? 0) * LAYER], i * 3);
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.setAttribute('finish', new BufferAttribute(finish, 3));
  return g;
}

export function join(parts: readonly BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries([...parts]);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Car parts have different attributes');
  return merged;
}

export function triangles(g: BufferGeometry): number {
  return (g.index ?? g.getAttribute('position')).count / 3;
}
