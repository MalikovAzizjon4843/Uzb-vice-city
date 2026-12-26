import type { BufferGeometry, Material, Scene } from 'three';
import { BufferAttribute, BufferGeometry as Geometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Sphere, Vector3 } from 'three';
import { blockOrigin } from '../contracts/geo';
import { BLOCK_SIZE } from '../contracts/units';
import type { BlockPayload, MeshData, PropBatch } from './build/payload';
import { CELLS, PropKind, TRIM_CELLS } from './build/payload';
import type { WorldMaterials } from './materials';
import { RenderOrder, UP } from './materials';
import type { PropGeometries } from './propGeometry';

/** A cell is detailed closer than this... */
export const DETAIL_DISTANCE = 260;
/** ...and stays detailed up to this, so that it does not flip on the border. */
export const DETAIL_KEEP_DISTANCE = 300;

/** The same for what stands out of the walls. */
export const TRIM_DISTANCE = 90;
export const TRIM_KEEP_DISTANCE = 110;

export interface ViewResources {
  readonly scene: Scene;
  readonly materials: WorldMaterials;
  readonly props: PropGeometries;
}

interface Cell {
  readonly minX: number;
  readonly minZ: number;
  readonly near: Mesh | null;
  readonly far: Mesh | null;
  readonly trees: InstancedMesh | null;
  detailed: boolean;
}

interface TrimCell {
  readonly minX: number;
  readonly minZ: number;
  readonly mesh: Mesh;
}

/** What one block has in the scene. */
export class BlockView {
  readonly #group = new Group();
  readonly #resources: ViewResources;
  readonly #cells: Cell[] = [];
  readonly #trims: TrimCell[] = [];
  readonly #props: InstancedMesh[] = [];
  readonly #origin: { readonly x: number; readonly z: number };

  constructor(payload: BlockPayload, resources: ViewResources) {
    this.#resources = resources;
    this.#origin = blockOrigin(payload);
    const { materials } = resources;
    this.#group.position.set(this.#origin.x, 0, this.#origin.z);

    this.#flat(payload.ground, materials.ground, RenderOrder.Ground);
    this.#flat(payload.asphalt, materials.asphalt, RenderOrder.Asphalt);
    this.#flat(payload.markings, materials.asphalt, RenderOrder.Markings);

    const side = BLOCK_SIZE / CELLS;
    payload.cells.forEach((c, i) => {
      const near = this.#add(c.near, materials.building);
      const far = this.#add(c.far, materials.building);
      const trees = c.trees && this.#instances(c.trees);
      for (const m of [near, trees]) if (m) m.castShadow = true;
      if (near) near.visible = false;
      if (trees) trees.geometry = resources.props.farTree;
      this.#cells.push({
        minX: this.#origin.x + (i % CELLS) * side,
        minZ: this.#origin.z + Math.floor(i / CELLS) * side,
        near, far, trees, detailed: false,
      });
    });
    const trimSide = BLOCK_SIZE / TRIM_CELLS;
    payload.trims.forEach((data, i) => {
      const mesh = this.#add(data, materials.building);
      if (!mesh) return;
      mesh.castShadow = true;
      mesh.visible = false;
      this.#trims.push({
        minX: this.#origin.x + (i % TRIM_CELLS) * trimSide,
        minZ: this.#origin.z + Math.floor(i / TRIM_CELLS) * trimSide,
        mesh,
      });
    });
    for (const batch of payload.props) {
      const mesh = this.#instances(batch);
      mesh.castShadow = true;
      this.#props.push(mesh);
    }
    this.#group.updateMatrixWorld(true);
    // Nothing in a block ever moves.
    this.#group.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.matrixWorldAutoUpdate = false;
    });
  }

  show(): void {
    this.#resources.scene.add(this.#group);
  }

  /** Picks the level of detail for a viewer at a world position. */
  update(x: number, z: number): void {
    const side = BLOCK_SIZE / CELLS;
    let blockIsNear = false;
    for (const c of this.#cells) {
      const detailed = distanceToSquare(c, side, x, z) < (c.detailed ? DETAIL_KEEP_DISTANCE : DETAIL_DISTANCE);
      blockIsNear ||= detailed;
      if (detailed === c.detailed) continue;
      c.detailed = detailed;
      if (c.near) c.near.visible = detailed;
      if (c.far) c.far.visible = !detailed;
      if (c.trees) c.trees.geometry = detailed ? this.#resources.props.near[PropKind.Tree] : this.#resources.props.farTree;
    }
    for (const t of this.#trims) {
      t.mesh.visible = distanceToSquare(t, BLOCK_SIZE / TRIM_CELLS, x, z) < (t.mesh.visible ? TRIM_KEEP_DISTANCE : TRIM_DISTANCE);
    }
    for (const p of this.#props) p.visible = blockIsNear;
  }

  dispose(): void {
    this.#group.removeFromParent();
    this.#group.traverse((o) => {
      // Instances share their geometry with other blocks, their matrices are their own.
      if (o instanceof InstancedMesh) o.dispose();
      else if (o instanceof Mesh) (o.geometry as BufferGeometry).dispose();
    });
    this.#group.clear();
  }

  #flat(data: MeshData | null, material: Material, order: number): void {
    const mesh = this.#add(data, material);
    if (mesh) mesh.renderOrder = order;
  }

  #add(data: MeshData | null, material: Material): Mesh | null {
    if (!data) return null;
    const geometry = new Geometry();
    geometry.setAttribute('position', new BufferAttribute(data.position, 3));
    geometry.setAttribute('normal', new BufferAttribute(data.normal, 4, true));
    geometry.setAttribute('color', new BufferAttribute(data.color, 4, true));
    if (data.detail) geometry.setAttribute('detail', new BufferAttribute(data.detail, 4));
    geometry.setIndex(new BufferAttribute(data.index, 1));
    const [x, y, z, radius] = data.bounds;
    geometry.boundingSphere = new Sphere(new Vector3(x, y, z), radius);
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    this.#group.add(mesh);
    return mesh;
  }

  #instances({ kind, items }: PropBatch): InstancedMesh {
    const mesh = new InstancedMesh(this.#resources.props.near[kind], this.#resources.materials.prop, items.length / 4);
    const matrix = new Matrix4(), position = new Vector3(), turn = new Quaternion(), scale = new Vector3();
    for (let i = 0; i < mesh.count; i++) {
      const [x, z, yaw, s] = items.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      matrix.compose(position.set(x, 0, z), turn.setFromAxisAngle(UP, yaw), scale.setScalar(s));
      mesh.setMatrixAt(i, matrix);
    }
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    this.#group.add(mesh);
    return mesh;
  }
}

function distanceToSquare(at: { readonly minX: number; readonly minZ: number }, side: number, x: number, z: number): number {
  return Math.hypot(Math.max(at.minX - x, 0, x - at.minX - side), Math.max(at.minZ - z, 0, z - at.minZ - side));
}
