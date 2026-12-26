import { DataTexture, LinearFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three';
import type { BlockIndex } from '../contracts/geo';
import { BLOCK_SIZE } from '../contracts/units';
import { LIGHT_CELL, LIGHT_MARGIN, LIGHT_SIZE } from './build/lightTile';

/** Blocks on each side of the texture. More than are ever loaded in a row, so two never share a place. */
const BLOCKS = 8;
const SIDE = (BLOCKS * BLOCK_SIZE) / LIGHT_CELL;
const CORE = BLOCK_SIZE / LIGHT_CELL;
/** Metres that the texture covers before it repeats. */
export const LIGHT_SPAN = BLOCKS * BLOCK_SIZE;

export interface LitBlock extends BlockIndex {
  readonly light: Uint8Array<ArrayBuffer>;
}

/**
 * Light of street lamps and shop windows on the ground, as one picture of the city from above. Costs no draw call and no
 * light of three.js. It repeats every 4 km, so a block always has the same place in it.
 */
export class GroundLight {
  readonly #data = new Uint8Array(SIDE * SIDE);
  readonly texture = new DataTexture(this.#data, SIDE, SIDE, RedFormat, UnsignedByteType);

  constructor() {
    this.texture.wrapS = this.texture.wrapT = RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** `loaded` are the other blocks there are: lamps near a border light both sides of it. */
  add(block: LitBlock, loaded: Iterable<LitBlock>): void {
    this.#clear(block);
    this.#merge(block);
    for (const other of loaded) {
      if (Math.abs(other.bx - block.bx) <= 1 && Math.abs(other.bz - block.bz) <= 1) this.#merge(other);
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }

  #clear({ bx, bz }: BlockIndex): void {
    const x = wrap(bx * CORE);
    for (let row = 0; row < CORE; row++) {
      const start = wrap(bz * CORE + row) * SIDE + x;
      this.#data.fill(0, start, start + CORE);
    }
  }

  #merge({ bx, bz, light }: LitBlock): void {
    for (let row = 0; row < LIGHT_SIZE; row++) {
      const line = wrap(bz * CORE + row - LIGHT_MARGIN) * SIDE;
      for (let column = 0; column < LIGHT_SIZE; column++) {
        const value = light[row * LIGHT_SIZE + column]!;
        if (value === 0) continue;
        const at = line + wrap(bx * CORE + column - LIGHT_MARGIN);
        if (value > this.#data[at]!) this.#data[at] = value;
      }
    }
  }
}

const wrap = (v: number): number => ((v % SIDE) + SIDE) % SIDE;
