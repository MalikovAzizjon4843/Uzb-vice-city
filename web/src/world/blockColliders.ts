import type { Collider, ColliderDesc, World } from '@dimforge/rapier3d-compat';
import type { Rapier } from '../contracts/game';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import { blockOrigin } from '../contracts/geo';
import type { BlockPayload } from './build/payload';
import { PropKind } from './build/payload';

const PROPS_PER_STEP = 100;

/** Creates colliders piece by piece and pushes each to `out` at once, so that a half-made block can be undone. */
export function* addColliders(
  rapier: Rapier, physics: World, payload: BlockPayload, out: Collider[],
): Generator<void, void> {
  const origin = blockOrigin(payload);
  const add = (desc: ColliderDesc, group: number): void => {
    out.push(physics.createCollider(desc.setCollisionGroups(collisionGroups(group, 0xffff))));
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
  const batches = [...payload.cells.flatMap((c) => c.trees ?? []), ...payload.props];
  let made = 0;
  for (const { kind, items } of batches) {
    for (let i = 0; i < items.length; i += 4) {
      const x = origin.x + items[i]!, z = origin.z + items[i + 1]!, yaw = items[i + 2]!, scale = items[i + 3]!;
      for (const part of shapes(rapier, kind, scale)) {
        const { x: px, y, z: pz } = part.translation;
        const sin = Math.sin(yaw), cos = Math.cos(yaw);
        part.setTranslation(x + px * cos + pz * sin, y, z - px * sin + pz * cos);
        part.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
        add(part, CollisionGroup.Prop);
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
      return [post(0.22 * scale, 3 * scale)];
    case PropKind.StreetLamp:
      return [post(0.12, 7.6)];
    case PropKind.TrafficSignal:
      return [post(0.1, 4.2)];
    case PropKind.BusStop:
      return [Desc.cuboid(2, 1.3, 0.85).setTranslation(0, 1.3, 0)];
    case PropKind.Fountain:
      return [post(3.05, 1.8)];
    case PropKind.Fuel:
      return [post(0.25, 4.7, -4), post(0.25, 4.7, 4), post(0.5, 1.6, -2), post(0.5, 1.6, 2)];
  }
}
