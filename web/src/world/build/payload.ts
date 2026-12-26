import type { BlockIndex } from '../../contracts/geo';
import type { MapPoint, Road } from '../../contracts/block';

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
  /** Everything except trees and traffic lights, which the traffic module draws. */
  readonly props: readonly PropBatch[];
  readonly colliders: readonly TrimeshData[];
  /** Surface of every square metre, SURFACE_SIZE per row. */
  readonly surface: Uint8Array<ArrayBuffer>;
}

/** Cells per side of a block. A cell is the unit of level of detail. */
export const CELLS = 2;
/** Balconies and cornices are shown only very close, so their cells are smaller. */
export const TRIM_CELLS = 4;
/** Collision meshes are cut finer than cells, so that adding one never takes a whole frame. */
export const COLLIDER_CELLS = 4;
/** One surface sample per metre. */
export const SURFACE_SIZE = 512;

export interface CellPayload {
  readonly near: MeshData | null;
  readonly far: MeshData | null;
  readonly trees: PropBatch | null;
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

export const PropKind = { Tree: 0, StreetLamp: 1, BusStop: 2, Fountain: 3, Fuel: 4 } as const;
export type PropKind = (typeof PropKind)[keyof typeof PropKind];

export interface PropBatch {
  readonly kind: PropKind;
  /** x, z, yaw, scale for each. */
  readonly items: Float32Array<ArrayBuffer>;
}

export interface TrimeshData {
  readonly vertices: Float32Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
}

/** Buffers to move instead of copying when a payload leaves the worker. */
export function transferables(p: BlockPayload): ArrayBuffer[] {
  const out: ArrayBuffer[] = [p.surface.buffer];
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
    if (c.trees) out.push(c.trees.items.buffer);
  }
  for (const t of p.trims) mesh(t);
  for (const b of p.props) out.push(b.items.buffer);
  for (const c of p.colliders) out.push(c.vertices.buffer, c.indices.buffer);
  return out;
}
