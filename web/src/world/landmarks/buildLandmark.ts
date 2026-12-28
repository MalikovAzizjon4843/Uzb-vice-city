import type { FlatPoints, Projection } from '../../contracts/geo';
import { orientRing } from '../../contracts/geo';
import type { LandmarkConfig } from '../../contracts/landmark';
import { ColliderWriter } from '../build/buildings';
import type { MeshData, TrimeshData } from '../build/payload';
import { MODELS } from './models';
import { Lamp, Sculptor } from './sculptor';

/** Limits for one landmark with all its parts. A test holds every model to them. */
export const NEAR_TRIANGLES = 15_000;
export const FAR_TRIANGLES = 1_000;

export interface BuiltLandmark {
  readonly near: MeshData;
  readonly far: MeshData;
  /** World metres, like the meshes. */
  readonly collider: TrimeshData;
}

/** Everything of one landmark, in world metres. Pure, no three.js. */
export function buildLandmark(landmark: LandmarkConfig, projection: Projection): BuiltLandmark {
  const [near, far] = [false, true].map((isFar) => {
    const to = new Sculptor(isFar);
    for (const { model, heading, ...at } of landmark.parts) {
      const found = MODELS[model];
      if (!found) throw new Error(`Landmark ${landmark.id} needs the model "${model}", which does not exist`);
      const { x, z } = projection.toWorld(at);
      to.moveTo(x, z, (heading * Math.PI) / 180);
      to.flood = found.flood ?? (() => 0);
      to.lamp = found.lamp ?? Lamp.Sodium;
      found.build(to);
    }
    return to;
  }) as [Sculptor, Sculptor];
  const colliders = new ColliderWriter();
  for (const { ring, bottom, top } of near.solids) colliders.addPrism([orientRing(ring, 'outer')], bottom > 0 ? bottom : -1, top);
  const meshes = { near: near.finish(), far: far.finish(), collider: colliders.finish() };
  if (!meshes.near || !meshes.far || !meshes.collider) throw new Error(`Landmark ${landmark.id} is empty`);
  return meshes as BuiltLandmark;
}

/** Outlines in world metres. Buildings of the map with their centre inside are left out. */
export function replacedBy(landmarks: readonly LandmarkConfig[], projection: Projection): FlatPoints[] {
  return landmarks.flatMap(({ parts }) =>
    parts.map(({ replaces }) =>
      orientRing(replaces.flatMap((p) => {
        const { x, z } = projection.toWorld(p);
        return [x, z];
      }), 'outer'),
    ),
  );
}
