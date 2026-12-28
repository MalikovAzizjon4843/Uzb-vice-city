import type { MeshData } from './payload';

export type Rgb = number;
export type Detail = readonly [number, number, number, number];

const NO_DETAIL: Detail = [0, 0, 0, 0];

/** Collects vertices for one draw call. */
export class MeshWriter {
  readonly #position: number[] = [];
  readonly #normal: number[] = [];
  readonly #color: number[] = [];
  readonly #detail: number[] = [];
  readonly #index: number[] = [];
  readonly #hasDetail: boolean;

  constructor(hasDetail: boolean) {
    this.#hasDetail = hasDetail;
  }

  get vertexCount(): number {
    return this.#position.length / 3;
  }

  get triangleCount(): number {
    return this.#index.length / 3;
  }

  vertex(
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    color: Rgb, detail: Detail = NO_DETAIL, alpha = 255,
  ): number {
    const at = this.vertexCount;
    this.#position.push(x, y, z);
    this.#normal.push(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127), 0);
    this.#color.push((color >> 16) & 255, (color >> 8) & 255, color & 255, alpha);
    if (this.#hasDetail) this.#detail.push(...detail);
    return at;
  }

  /** Counter-clockwise seen from the front. */
  triangle(a: number, b: number, c: number): void {
    this.#index.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.#index.push(a, b, c, a, c, d);
  }

  /** Flat triangle with its own normal, corners counter-clockwise seen from the front. */
  face(p: readonly number[], q: readonly number[], r: readonly number[], color: Rgb): void {
    const ux = q[0]! - p[0]!, uy = q[1]! - p[1]!, uz = q[2]! - p[2]!;
    const vx = r[0]! - p[0]!, vy = r[1]! - p[1]!, vz = r[2]! - p[2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-6) return;
    const add = (c: readonly number[]): number =>
      this.vertex(c[0]!, c[1]!, c[2]!, nx / length, ny / length, nz / length, color);
    this.triangle(add(p), add(q), add(r));
  }

  finish(): MeshData | null {
    if (this.#index.length === 0) return null;
    const p = this.#position;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) {
      const axis = i % 3;
      min[axis] = Math.min(min[axis]!, p[i]!);
      max[axis] = Math.max(max[axis]!, p[i]!);
    }
    const mid = (axis: number): number => (min[axis]! + max[axis]!) / 2;
    const radius = Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) / 2;
    return {
      position: new Float32Array(p),
      normal: new Int8Array(this.#normal),
      color: new Uint8Array(this.#color),
      detail: this.#hasDetail ? new Float32Array(this.#detail) : null,
      index: this.vertexCount <= 0xffff ? new Uint16Array(this.#index) : new Uint32Array(this.#index),
      bounds: [mid(0), mid(1), mid(2), radius],
    };
  }
}
