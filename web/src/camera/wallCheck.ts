import type { World } from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import type { Rapier } from '../contracts/game';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import type { FreePath } from './cameraRig';

/** Keeps the near plane out of walls, metres. */
const CAMERA_RADIUS = 0.3;
const NO_ROTATION = { x: 0, y: 0, z: 0, w: 1 };

/** Sweeps a small ball from the car to the camera and stops it at the first building. */
export function createWallCheck(rapier: Rapier, physics: World): FreePath {
  const ball = new rapier.Ball(CAMERA_RADIUS);
  const walls = collisionGroups(CollisionGroup.Vehicle, CollisionGroup.Building);
  const path = new Vector3();
  return (from, to) => {
    path.subVectors(to, from);
    const hit = physics.castShape(from, NO_ROTATION, path, ball, 0, 1, true, undefined, walls);
    return hit ? hit.time_of_impact : 1;
  };
}
