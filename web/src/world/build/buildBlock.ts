import type { BlockData } from '../../contracts/block';
import { BLOCK_SIZE } from '../../contracts/units';
import { ColliderWriter, addBuildingFar, addBuildingNear } from './buildings';
import { buildGround } from './ground';
import { MeshWriter } from './meshWriter';
import type { BlockPayload } from './payload';
import { CELLS, COLLIDER_CELLS } from './payload';
import { centroid } from './polygon';
import { buildProps } from './props';
import { buildFootprints, buildSurface } from './surface';

/** All the heavy work for one block. Pure, so it runs in the worker and in tests. */
export function buildBlock(block: BlockData): BlockPayload {
  const cells = Array.from({ length: CELLS ** 2 }, () => ({ near: new MeshWriter(true), far: new MeshWriter(true) }));
  const colliders = Array.from({ length: COLLIDER_CELLS ** 2 }, () => new ColliderWriter());

  for (const b of block.buildings) {
    const { x, z } = centroid(b.rings[0]!);
    const cell = cells[gridIndex(x, z, CELLS)]!;
    addBuildingNear(cell.near, b);
    addBuildingFar(cell.far, b);
    colliders[gridIndex(x, z, COLLIDER_CELLS)]!.add(b);
  }

  const surface = buildSurface(block);
  const { trees, props } = buildProps(block, surface, buildFootprints(block));
  return {
    bx: block.bx,
    bz: block.bz,
    roads: block.roads,
    points: block.points,
    ...buildGround(block),
    cells: cells.map((c, i) => ({ near: c.near.finish(), far: c.far.finish(), trees: trees[i] ?? null })),
    props,
    colliders: colliders.map((c) => c.finish()).filter((c) => c !== null),
    surface,
  };
}

function gridIndex(x: number, z: number, side: number): number {
  const clamp = (v: number): number => Math.min(side - 1, Math.max(0, Math.floor((v / BLOCK_SIZE) * side)));
  return clamp(z) * side + clamp(x);
}
