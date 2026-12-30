import type { BlockIndex } from '../../contracts/geo';
import type { MapPoint, Road } from '../../contracts/block';
import type { FloraBatch } from './flora';

/** Everything the worker makes from one block file. Coordinates are block-local metres. */
export interface BlockPayload extends BlockIndex {
  readonly roads: readonly Road[];
  readonly points: readonly MapPoint[];
  /** Ground cover and pavements, then carriageways, then what is painted on them. Drawn in this order, without depth. */
  readonly ground: MeshData | null;
  readonly asphalt: MeshData | null;
  readonly markings: MeshData | null;
  /** CELLS x CELLS, row by row from the north-west. */
  readonly cells: readonly CellPayload[];
  /** TRIM_CELLS x TRIM_CELLS in the same order: what stands out of the walls. */
  readonly trims: readonly (MeshData | null)[];
  /** What street lamps and shop windows shed on the ground, see lightTile.ts. */
  readonly light: Uint8Array<ArrayBuffer>;
  /** KERB_CELLS x KERB_CELLS in the same order: kerb stones that rise from the ground. */
  readonly kerbs: readonly (MeshData | null)[];
  /** Everything that stands around except traffic lights, which the traffic module draws. */
  readonly props: readonly PropBatch[];
  /** Bushes and flower beds, only for the Ultra level. */
  readonly flora: readonly FloraBatch[];
  readonly colliders: readonly TrimeshData[];
  /** Surface of every square metre, SURFACE_SIZE per row. */
  readonly surface: Uint8Array<ArrayBuffer>;
}

/** Cells per side of a block. A cell is the unit of level of detail. */
export const CELLS = 2;
/** Balconies and cornices are shown only very close, so their cells are smaller. */
export const TRIM_CELLS = 4;
export const KERB_CELLS = 4;
/** Trees, lamps and the like are shown and hidden in small groups. */
export const PROP_CELLS = 8;
/** Collision meshes are cut finer than cells, so that adding one never takes a whole frame. */
export const COLLIDER_CELLS = 4;
/** One surface sample per metre. */
export const SURFACE_SIZE = 512;

export interface CellPayload {
  readonly near: MeshData | null;
  readonly far: MeshData | null;
}

export interface MeshData {
  readonly position: Float32Array<ArrayBuffer>;
  /** Four components only for alignment. */
  readonly normal: Int8Array<ArrayBuffer>;
  /** sRGB. The meaning of alpha depends on the material. */
  readonly color: Uint8Array<ArrayBuffer>;
  /** Input of the facade or marking shader, see materials.ts. */
  readonly detail: Float32Array<ArrayBuffer> | null;
  readonly index: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
  /** Bounding sphere: x, y, z, radius. */
  readonly bounds: readonly [number, number, number, number];
}

/** `Tree` is a small round one, as in yards. */
export const PropKind = {
  Tree: 0, StreetLamp: 1, BusStop: 2, Fountain: 3, Fuel: 4, Plane: 5, Spruce: 6, Poplar: 7, Bench: 8, Fence: 9,
} as const;
export type PropKind = (typeof PropKind)[keyof typeof PropKind];

export function isTree(kind: PropKind): boolean {
  return kind === PropKind.Tree || kind === PropKind.Plane || kind === PropKind.Spruce || kind === PropKind.Poplar;
}

/** How many of a group are there when only this share of them is wanted. The first ones stay. */
export function keptOf(count: number, share: number): number {
  return Math.ceil(count * share - 1e-6);
}

export interface PropBatch {
  readonly kind: PropKind;
  /** x, z, yaw, scale for each, one cell after another. Fences are stretched only along their length. */
  readonly items: Float32Array<ArrayBuffer>;
  /** Where each of the PROP_CELLS x PROP_CELLS cells begins, and the end of the last one. */
  readonly starts: Uint16Array<ArrayBuffer>;
}

export interface TrimeshData {
  readonly vertices: Float32Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
}

/** Buffers to move instead of copying when a payload leaves the worker. */
export function transferables(p: BlockPayload): ArrayBuffer[] {
  const out: ArrayBuffer[] = [p.surface.buffer, p.light.buffer];
  const mesh = (m: MeshData | null): void => {
    if (!m) return;
    out.push(m.position.buffer, m.normal.buffer, m.color.buffer, m.index.buffer);
    if (m.detail) out.push(m.detail.buffer);
  };
  mesh(p.ground);
  mesh(p.asphalt);
  mesh(p.markings);
  for (const c of p.cells) {
    mesh(c.near);
    mesh(c.far);
  }
  for (const t of p.trims) mesh(t);
  for (const k of p.kerbs) mesh(k);
  for (const b of p.props) out.push(b.items.buffer, b.starts.buffer);
  for (const b of p.flora) out.push(b.items.buffer);
  for (const c of p.colliders) out.push(c.vertices.buffer, c.indices.buffer);
  return out;
}
