import { BoxGeometry, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import { headingToYaw } from '../contracts/geo';
import type { CreateVehicle } from '../contracts/vehicle';

const UP = new Vector3(0, 1, 0);
const HALF = { x: 0.9, y: 0.6, z: 2.1 };

/** PLACEHOLDER for stage 1C: a box that drops onto the ground. It cannot be driven. */
export const createVehicle: CreateVehicle = async (ctx, { spawn }) => {
  const { rapier, physics, scene } = ctx;
  const body = physics.createRigidBody(rapier.RigidBodyDesc.dynamic());
  physics.createCollider(
    rapier.ColliderDesc.cuboid(HALF.x, HALF.y, HALF.z).setCollisionGroups(
      collisionGroups(CollisionGroup.Vehicle, 0xffff),
    ),
    body,
  );
  const mesh = new Mesh(
    new BoxGeometry(HALF.x * 2, HALF.y * 2, HALF.z * 2),
    new MeshStandardMaterial({ color: 0xd97706 }),
  );
  scene.add(mesh);

  const state = {
    position: new Vector3(),
    quaternion: new Quaternion(),
    velocity: new Vector3(),
    speed: 0,
    heading: 0,
    gear: 0,
    rpm: 0,
    steerAngle: 0,
    wheelsOnGround: 0,
  };
  const previous = { position: new Vector3(), quaternion: new Quaternion() };
  const current = { position: new Vector3(), quaternion: new Quaternion() };
  const readBody = (): void => {
    current.position.copy(body.translation());
    current.quaternion.copy(body.rotation());
  };

  const reset = (at: { x: number; z: number; heading: number }): void => {
    body.setTranslation({ x: at.x, y: 2, z: at.z }, true);
    body.setRotation(new Quaternion().setFromAxisAngle(UP, headingToYaw(at.heading)), true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    readBody();
    previous.position.copy(current.position);
    previous.quaternion.copy(current.quaternion);
    state.position.copy(current.position);
    state.quaternion.copy(current.quaternion);
    state.heading = at.heading;
  };
  reset(spawn);

  return {
    state,
    reset,
    setInput: () => {},
    postPhysics() {
      previous.position.copy(current.position);
      previous.quaternion.copy(current.quaternion);
      readBody();
    },
    update(_frameDt, alpha) {
      state.position.lerpVectors(previous.position, current.position, alpha);
      state.quaternion.slerpQuaternions(previous.quaternion, current.quaternion, alpha);
      state.velocity.copy(body.linvel());
      mesh.position.copy(state.position);
      mesh.quaternion.copy(state.quaternion);
    },
    dispose() {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      physics.removeRigidBody(body);
    },
  };
};
