import type { BlockData } from '../../contracts/block';
import { blockIndexAt } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import { Surface } from '../../contracts/world';
import { addBuildingTrim } from './buildingTrim';
import { ColliderWriter, addBuildingFar, addBuildingNear } from './buildings';
import { buildGround } from './ground';
import { planLooks } from './facades';
import { MeshWriter } from './meshWriter';
import type { BlockPayload } from './payload';
import { CELLS, COLLIDER_CELLS, SURFACE_SIZE, TRIM_CELLS } from './payload';
import { centroid } from './polygon';
import { buildProps } from './props';
import { buildFootprints, buildSurface } from './surface';

/** All the heavy work for one block. Pure, so it runs in the worker and in tests. */
export function buildBlock(block: BlockData): BlockPayload {
  const cells = Array.from({ length: CELLS ** 2 }, () => ({ near: new MeshWriter(true), far: new MeshWriter(true) }));
  const colliders = Array.from({ length: COLLIDER_CELLS ** 2 }, () => new ColliderWriter());

  const trims = Array.from({ length: TRIM_CELLS ** 2 }, () => new MeshWriter(true));
  const surface = buildSurface(block);
  const footprints = buildFootprints(block);
  const looks = planLooks(block);

  // Outside of the block nothing is known, so nothing is in the way there.
  const sample = (from: Uint8Array, x: number, z: number): number =>
    x < 0 || z < 0 || x >= SURFACE_SIZE || z >= SURFACE_SIZE ? 0 : from[Math.floor(z) * SURFACE_SIZE + Math.floor(x)]!;
  const isOpen = (x: number, z: number): boolean => sample(footprints, x, z) === 0;

  block.buildings.forEach((b, i) => {
    const look = looks[i]!;
    const { x, z } = centroid(b.rings[0]!);
    const cell = cells[gridIndex(x, z, CELLS)]!;
    const collider = colliders[gridIndex(x, z, COLLIDER_CELLS)]!;
    addBuildingNear(cell.near, b, look);
    addBuildingFar(cell.far, b, look);
    collider.add(b);
    addBuildingTrim(trims[gridIndex(x, z, TRIM_CELLS)]!, b, look, {
      isOpen,
      // A column outside of the block could stand on a road of the next one.
      isFree: (px, pz) =>
        isOpen(px, pz) && blockIndexAt(px, pz).bx === 0 && blockIndexAt(px, pz).bz === 0 && sample(surface, px, pz) !== Surface.Asphalt,
      post: (ring, height) => collider.addPost(ring, height),
    });
  });

  const { trees, props } = buildProps(block, surface, footprints);
  return {
    bx: block.bx,
    bz: block.bz,
    roads: block.roads,
    points: block.points,
    ...buildGround(block),
    cells: cells.map((c, i) => ({ near: c.near.finish(), far: c.far.finish(), trees: trees[i] ?? null })),
    trims: trims.map((t) => t.finish()),
    props,
    colliders: colliders.map((c) => c.finish()).filter((c) => c !== null),
    surface,
  };
}

function gridIndex(x: number, z: number, side: number): number {
  const clamp = (v: number): number => Math.min(side - 1, Math.max(0, Math.floor((v / BLOCK_SIZE) * side)));
  return clamp(z) * side + clamp(x);
}
