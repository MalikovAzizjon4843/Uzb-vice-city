import type { Collider, ColliderDesc, World } from '@dimforge/rapier3d-compat';
import type { Rapier } from '../contracts/game';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import { blockOrigin } from '../contracts/geo';
import type { BlockPayload } from './build/payload';
import { PropKind, isTree, keptOf } from './build/payload';
import { FENCE_LENGTH } from './build/streetside';

const PROPS_PER_STEP = 100;

/** A tree that a lower level of detail may leave out, and which one of its cell it is. */
export interface TreeCollider {
  readonly collider: Collider;
  readonly rank: number;
  readonly of: number;
}

/** Nobody may hit a tree that is not drawn. */
export function thinTrees(trees: readonly TreeCollider[], share: number): void {
  for (const { collider, rank, of } of trees) {
    const wanted = rank < keptOf(of, share);
    if (collider.isEnabled() !== wanted) collider.setEnabled(wanted);
  }
}

/** Creates colliders piece by piece and pushes each to `out` at once, so that a half-made block can be undone. */
export function* addColliders(
  rapier: Rapier, physics: World, payload: BlockPayload, out: Collider[], trees?: TreeCollider[],
): Generator<void, void> {
  const origin = blockOrigin(payload);
  const add = (desc: ColliderDesc, group: number): Collider => {
    const collider = physics.createCollider(desc.setCollisionGroups(collisionGroups(group, 0xffff)));
    out.push(collider);
    return collider;
  };
  // Makes the car slide along a wall instead of catching on the edges between triangles.
  const flags = rapier.TriMeshFlags.FIX_INTERNAL_EDGES;
  for (const { vertices, indices } of payload.colliders) {
    add(
      rapier.ColliderDesc.trimesh(vertices, indices, flags).setTranslation(origin.x, 0, origin.z).setFriction(0.3),
      CollisionGroup.Building,
    );
    yield;
  }
  let made = 0;
  for (const { kind, items, starts } of payload.props) {
    let cell = 0;
    for (let i = 0; i < items.length; i += 4) {
      const x = origin.x + items[i]!, z = origin.z + items[i + 1]!, yaw = items[i + 2]!, scale = items[i + 3]!;
      while (i / 4 >= starts[cell + 1]!) cell++;
      for (const part of shapes(rapier, kind, scale)) {
        const { x: px, y, z: pz } = part.translation;
        const sin = Math.sin(yaw), cos = Math.cos(yaw);
        part.setTranslation(x + px * cos + pz * sin, y, z - px * sin + pz * cos);
        part.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
        const collider = add(part, CollisionGroup.Prop);
        if (trees && isTree(kind)) trees.push({ collider, rank: i / 4 - starts[cell]!, of: starts[cell + 1]! - starts[cell]! });
      }
      if (++made % PROPS_PER_STEP === 0) yield;
    }
  }
}

/** Must match the models in propGeometry.ts. */
function shapes(rapier: Rapier, kind: PropKind, scale: number): ColliderDesc[] {
  const { ColliderDesc: Desc } = rapier;
  const post = (radius: number, height: number, x = 0): ColliderDesc =>
    Desc.cylinder(height / 2, radius).setTranslation(x, height / 2, 0);
  switch (kind) {
    case PropKind.Tree:
    case PropKind.Poplar:
    case PropKind.Spruce:
      return [post(0.22 * scale, 3 * scale)];
    case PropKind.Plane:
      return [post(0.4 * scale, 4.5 * scale)];
    case PropKind.StreetLamp:
      return [post(0.14, 7.5)];
    case PropKind.Bench:
      return [Desc.cuboid(0.9, 0.42, 0.24).setTranslation(0, 0.42, 0.05)];
    case PropKind.Fence:
      return [Desc.cuboid((FENCE_LENGTH / 2) * scale, 0.45, 0.04).setTranslation(0, 0.45, 0)];
    case PropKind.BusStop:
      return [Desc.cuboid(2, 1.3, 0.85).setTranslation(0, 1.3, 0)];
    case PropKind.Fountain:
      return [post(3.05, 1.8)];
    case PropKind.Fuel:
      return [post(0.25, 4.7, -4), post(0.25, 4.7, 4), post(0.5, 1.6, -2), post(0.5, 1.6, 2)];
  }
}
