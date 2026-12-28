import type { Collider } from '@dimforge/rapier3d-compat';
import { BufferAttribute, BufferGeometry, Mesh, Sphere, Vector3 } from 'three';
import type { GameContext } from '../../contracts/game';
import { CollisionGroup, collisionGroups } from '../../contracts/game';
import type { Projection } from '../../contracts/geo';
import type { LandmarkConfig } from '../../contracts/landmark';
import type { MeshData } from '../build/payload';
import type { WorldMaterials } from '../materials';
import { buildLandmark } from './buildLandmark';
import { Layer } from './layers';

/** The fine model is shown up to this far from its edge, and stays a little longer so that it does not flip. */
export const NEAR_DISTANCE = 170;
export const NEAR_KEEP_DISTANCE = 200;

interface Placed {
  readonly near: Mesh;
  readonly far: Mesh;
  readonly bounds: Sphere;
}

/** Famous buildings. A city has few of them, so all are there from the start and none is ever unloaded. */
export class LandmarkField {
  readonly #placed: Placed[] = [];
  readonly #colliders: Collider[] = [];
  readonly #ctx: GameContext;

  constructor(ctx: GameContext, materials: WorldMaterials, landmarks: readonly LandmarkConfig[], projection: Projection) {
    this.#ctx = ctx;
    const { scene, rapier, physics } = ctx;
    const layers = new Set<number>();
    for (const landmark of landmarks) {
      const { near, far, collider } = buildLandmark(landmark, projection);
      for (let i = 2; i < near.detail!.length; i += 4) layers.add(near.detail![i]!);
      const fine = toMesh(near, materials), coarse = toMesh(far, materials);
      fine.castShadow = true;
      fine.visible = false;
      scene.add(fine, coarse);
      this.#placed.push({ near: fine, far: coarse, bounds: fine.geometry.boundingSphere! });
      const shape = rapier.ColliderDesc.trimesh(collider.vertices, collider.indices, rapier.TriMeshFlags.FIX_INTERNAL_EDGES);
      this.#colliders.push(physics.createCollider(shape.setFriction(0.3).setCollisionGroups(collisionGroups(CollisionGroup.Building, 0xffff))));
    }
    // The wall behind a screen is the next layer.
    for (const layer of [Layer.Screen, Layer.Fins]) if (layers.has(layer)) layers.add(layer + 1);
    if (layers.size > 0) materials.paintLandmarks(layers);
  }

  /** Picks the level of detail for a viewer at a world position. */
  update(x: number, z: number): void {
    for (const { near, far, bounds } of this.#placed) {
      const distance = Math.hypot(x - bounds.center.x, z - bounds.center.z) - bounds.radius;
      const isNear = distance < (near.visible ? NEAR_KEEP_DISTANCE : NEAR_DISTANCE);
      near.visible = isNear;
      far.visible = !isNear;
    }
  }

  dispose(): void {
    for (const { near, far } of this.#placed.splice(0)) {
      for (const mesh of [near, far]) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
      }
    }
    for (const c of this.#colliders.splice(0)) this.#ctx.physics.removeCollider(c, false);
  }
}

function toMesh(data: MeshData, materials: WorldMaterials): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.position, 3));
  geometry.setAttribute('normal', new BufferAttribute(data.normal, 4, true));
  geometry.setAttribute('color', new BufferAttribute(data.color, 4, true));
  geometry.setAttribute('detail', new BufferAttribute(data.detail!, 4));
  geometry.setIndex(new BufferAttribute(data.index, 1));
  const [x, y, z, radius] = data.bounds;
  geometry.boundingSphere = new Sphere(new Vector3(x, y, z), radius);
  const mesh = new Mesh(geometry, materials.landmark);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
