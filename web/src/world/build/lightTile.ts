import { BLOCK_SIZE } from '../../contracts/units';

/** Metres per texel. The light is soft, so more would not show. */
export const LIGHT_CELL = 2;
/** Texels around the block, for lamps close to its border. */
export const LIGHT_MARGIN = 8;
export const LIGHT_SIZE = BLOCK_SIZE / LIGHT_CELL + 2 * LIGHT_MARGIN;

const LAMP_REACH = 16;
const LAMP_HEIGHT = 6;
const SHOP_REACH = 8;

/** Collects the light that falls on the ground of one block. */
export class LightTile {
  readonly #sum = new Float32Array(LIGHT_SIZE * LIGHT_SIZE);

  lamp(x: number, z: number): void {
    this.#each(x - LAMP_REACH, z - LAMP_REACH, x + LAMP_REACH, z + LAMP_REACH, (px, pz) => {
      const r = Math.hypot(px - x, pz - z);
      if (r >= LAMP_REACH) return 0;
      const falloff = 1 / (1 + (r / LAMP_HEIGHT) ** 2);
      return falloff ** 1.5 * (1 - (r / LAMP_REACH) ** 2);
    });
  }

  /** Shop windows along a wall whose outer side is on the right of a -> b. */
  shopFront(ax: number, az: number, bx: number, bz: number): void {
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1) return;
    const tx = (bx - ax) / length, tz = (bz - az) / length;
    const r = SHOP_REACH;
    this.#each(Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r, (px, pz) => {
      const along = (px - ax) * tx + (pz - az) * tz, out = (px - ax) * -tz + (pz - az) * tx;
      if (out < -LIGHT_CELL || out > r) return 0;
      const beside = Math.max(0, -along, along - length);
      return 0.75 * Math.exp(-Math.max(0, out) / 2.6) * Math.max(0, 1 - beside / 3) * (1 - Math.max(0, out) / r);
    });
  }

  finish(): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(this.#sum.length);
    // Overlapping pools add up, but never to a glaring spot.
    for (let i = 0; i < out.length; i++) out[i] = Math.round(255 * (1 - Math.exp(-1.35 * this.#sum[i]!)));
    return out;
  }

  #each(x0: number, z0: number, x1: number, z1: number, light: (x: number, z: number) => number): void {
    const from = (v: number): number => Math.max(0, Math.floor(v / LIGHT_CELL) + LIGHT_MARGIN);
    const to = (v: number): number => Math.min(LIGHT_SIZE - 1, Math.ceil(v / LIGHT_CELL) + LIGHT_MARGIN);
    for (let row = from(z0); row <= to(z1); row++) {
      for (let column = from(x0); column <= to(x1); column++) {
        const value = light((column - LIGHT_MARGIN + 0.5) * LIGHT_CELL, (row - LIGHT_MARGIN + 0.5) * LIGHT_CELL);
        if (value > 0) this.#sum[row * LIGHT_SIZE + column]! += value;
      }
    }
  }
}
