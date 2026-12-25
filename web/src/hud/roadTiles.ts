import type { Road } from '../contracts/block';
import { RoadClass } from '../contracts/block';
import { BLOCK_SIZE } from '../contracts/units';
import type { LoadedBlock } from '../contracts/world';
import { blockKey } from '../contracts/world';

/** Tile pixels per metre. The minimap never shows more than about this many. */
const SCALE = 1.5;
/** Round ends reach over the block border and hide the seam between tiles, metres. */
const MARGIN = 12;
/** Thinner roads would disappear at minimap scale, metres. */
const MIN_ROAD_WIDTH = 7;
const PATH_WIDTH = 2.5;

export const TILE_SIDE = BLOCK_SIZE + 2 * MARGIN;

export interface RoadStyle {
  readonly color: string;
  readonly width: number;
  /** Higher ones are painted later. */
  readonly rank: number;
}

export function roadStyle(road: Pick<Road, 'class' | 'width'>): RoadStyle {
  const width = Math.max(MIN_ROAD_WIDTH, road.width);
  switch (road.class) {
    case RoadClass.Motorway:
    case RoadClass.Trunk:
    case RoadClass.Primary:
      return { color: '#f2b84b', width, rank: 3 };
    case RoadClass.Secondary:
    case RoadClass.Tertiary:
      return { color: '#dfe7ea', width, rank: 2 };
    case RoadClass.Pedestrian:
    case RoadClass.Footway:
    case RoadClass.Rail:
    case RoadClass.Tram:
      return { color: '#4b6169', width: PATH_WIDTH, rank: 0 };
    default:
      return { color: '#8fa3aa', width, rank: 1 };
  }
}

/** Distance from a point to the closest place in the block, metres. 0 inside it. */
export function distanceToBlock({ bx, bz }: { bx: number; bz: number }, x: number, z: number): number {
  const outside = (v: number, min: number): number => Math.max(min - v, 0, v - min - BLOCK_SIZE);
  return Math.hypot(outside(x, bx * BLOCK_SIZE), outside(z, bz * BLOCK_SIZE));
}

/** Roads of nearby blocks, each drawn once into its own picture. */
export class RoadTiles {
  readonly #blocks: ReadonlyMap<string, LoadedBlock>;
  readonly #tiles = new Map<LoadedBlock, HTMLCanvasElement>();

  constructor(blocks: ReadonlyMap<string, LoadedBlock>) {
    this.#blocks = blocks;
  }

  /** Drops far and unloaded blocks and draws at most one new tile, so that no frame gets long. */
  update(x: number, z: number, reach: number): void {
    for (const [block, tile] of this.#tiles) {
      const loaded = this.#blocks.get(blockKey(block)) === block;
      if (!loaded || distanceToBlock(block, x, z) > reach * 1.5) this.#drop(block, tile);
    }
    let next: LoadedBlock | null = null;
    let nearest = reach;
    for (const block of this.#blocks.values()) {
      const distance = distanceToBlock(block, x, z);
      if (distance > nearest || this.#tiles.has(block)) continue;
      next = block;
      nearest = distance;
    }
    if (next) this.#tiles.set(next, drawTile(next));
  }

  /** The context must already be in world metres. */
  paint(ctx: CanvasRenderingContext2D): void {
    for (const [{ bx, bz }, tile] of this.#tiles) {
      ctx.drawImage(tile, bx * BLOCK_SIZE - MARGIN, bz * BLOCK_SIZE - MARGIN, TILE_SIDE, TILE_SIDE);
    }
  }

  dispose(): void {
    for (const [block, tile] of this.#tiles) this.#drop(block, tile);
  }

  #drop(block: LoadedBlock, tile: HTMLCanvasElement): void {
    this.#tiles.delete(block);
    // Safari keeps the memory of a canvas until its size is 0.
    tile.width = tile.height = 0;
  }
}

function drawTile(block: LoadedBlock): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = tile.height = Math.ceil(TILE_SIDE * SCALE);
  const ctx = tile.getContext('2d');
  if (!ctx) return tile;
  ctx.scale(SCALE, SCALE);
  ctx.translate(MARGIN, MARGIN);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const roads = block.roads
    .filter((road) => !road.tunnel)
    .map((road) => ({ road, style: roadStyle(road) }))
    .sort((a, b) => a.style.rank - b.style.rank);
  for (const { road, style } of roads) {
    const p = road.points;
    ctx.beginPath();
    for (let i = 0; i + 1 < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width;
    ctx.stroke();
  }
  return tile;
}
