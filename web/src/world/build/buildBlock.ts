import type { BlockData, Building } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { blockIndexAt, blockOrigin } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import { Surface } from '../../contracts/world';
import { roundBends } from './bends';
import { addBuildingTrim } from './buildingTrim';
import { ColliderWriter, addBuildingFar, addBuildingNear, isGrounded } from './buildings';
import { buildFlora } from './flora';
import { buildGround } from './ground';
import type { Look } from './facades';
import { hasShops, planLooks } from './facades';
import { buildKerbs } from './kerbs';
import { LightTile } from './lightTile';
import { planMedians } from './medians';
import { MeshWriter } from './meshWriter';
import type { BlockPayload, PropBatch } from './payload';
import { CELLS, COLLIDER_CELLS, PropKind, SURFACE_SIZE, TRIM_CELLS } from './payload';
import { centroid, isInside } from './polygon';
import { buildProps } from './props';
import { LAMP_ARM } from './streetside';
import { buildFootprints, buildSurface } from './surface';

/**
 * All the heavy work for one block. Pure, so it runs in the worker and in tests. Inside of `replaced`, outlines in world
 * metres, stand landmarks: buildings there are not drawn, and nothing else is put there.
 */
export function buildBlock(file: BlockData, replaced: readonly FlatPoints[] = []): BlockPayload {
  const map: BlockData = { ...file, roads: roundBends(file.roads) };
  const origin = blockOrigin(map);
  const cleared = replaced.map((ring) => ring.map((v, i) => v - (i % 2 === 0 ? origin.x : origin.z)));
  const block = cleared.length === 0 ? map : { ...map, buildings: map.buildings.filter((b) => !isReplaced(b, cleared)) };
  const cells = Array.from({ length: CELLS ** 2 }, () => ({ near: new MeshWriter(true), far: new MeshWriter(true) }));
  const colliders = Array.from({ length: COLLIDER_CELLS ** 2 }, () => new ColliderWriter());

  const trims = Array.from({ length: TRIM_CELLS ** 2 }, () => new MeshWriter(true));
  const surface = buildSurface(block);
  const footprints = buildFootprints(map, cleared);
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

  const medians = planMedians(block.roads);
  const props = buildProps(block, surface, footprints, medians);
  return {
    bx: block.bx,
    bz: block.bz,
    roads: block.roads,
    points: block.points,
    ...buildGround(block, medians),
    cells: cells.map((c) => ({ near: c.near.finish(), far: c.far.finish() })),
    trims: trims.map((t) => t.finish()),
    kerbs: buildKerbs(block.roads, block.points),
    props,
    flora: buildFlora(block, isOpen, medians, props),
    light: buildLight(block, looks, props),
    colliders: colliders.map((c) => c.finish()).filter((c) => c !== null),
    surface,
  };
}

/** True for a building whose centre lies inside one of the outlines. */
export function isReplaced(b: Building, outlines: readonly FlatPoints[]): boolean {
  const { x, z } = centroid(b.rings[0]!);
  return outlines.some((ring) => isInside(ring, x, z));
}

/** Light on the ground: from the lamps, and from the windows of shops. */
function buildLight(block: BlockData, looks: readonly Look[], props: readonly PropBatch[]): Uint8Array<ArrayBuffer> {
  const tile = new LightTile();
  for (const { kind, items } of props) {
    if (kind !== PropKind.StreetLamp) continue;
    for (let i = 0; i < items.length; i += 4) {
      const yaw = items[i + 2]!;
      tile.lamp(items[i]! - Math.sin(yaw) * LAMP_ARM, items[i + 1]! - Math.cos(yaw) * LAMP_ARM);
    }
  }
  block.buildings.forEach((b, i) => {
    const look = looks[i]!, ring = b.rings[0]!;
    if (!hasShops(look) || !isGrounded(b)) return;
    look.fronts.forEach((front, k) => {
      const j = (k * 2 + 2) % ring.length;
      if (front) tile.shopFront(ring[k * 2]!, ring[k * 2 + 1]!, ring[j]!, ring[j + 1]!);
    });
  });
  return tile.finish();
}

function gridIndex(x: number, z: number, side: number): number {
  const clamp = (v: number): number => Math.min(side - 1, Math.max(0, Math.floor((v / BLOCK_SIZE) * side)));
  return clamp(z) * side + clamp(x);
}
