import type { BufferGeometry, Material, Scene } from 'three';
import { BufferAttribute, BufferGeometry as Geometry, Group, Mesh, Sphere, Vector3 } from 'three';
import { blockOrigin } from '../contracts/geo';
import { BLOCK_SIZE } from '../contracts/units';
import type { BlockPayload, MeshData } from './build/payload';
import { CELLS, KERB_CELLS, TRIM_CELLS } from './build/payload';
import type { WorldMaterials } from './materials';
import { GRASS_LAYER, RenderOrder } from './materials';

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
}

interface Cell {
  readonly minX: number;
  readonly minZ: number;
  readonly near: Mesh | null;
  readonly far: Mesh | null;
  detailed: boolean;
}

/** What is shown only very close. */
interface TrimCell {
  readonly side: number;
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
  readonly #origin: { readonly x: number; readonly z: number };

  constructor(payload: BlockPayload, resources: ViewResources) {
    this.#resources = resources;
    this.#origin = blockOrigin(payload);
    const { materials } = resources;
    this.#group.position.set(this.#origin.x, 0, this.#origin.z);

    this.#flat(payload.ground, materials.ground, RenderOrder.Ground)?.layers.enable(GRASS_LAYER);
    const asphalt = this.#flat(payload.asphalt, materials.asphalt, RenderOrder.Asphalt);
    asphalt?.layers.enable(GRASS_LAYER);
    if (asphalt) {
      const cover = new Mesh(asphalt.geometry, materials.cover);
      cover.renderOrder = RenderOrder.Cover;
      this.#group.add(cover);
    }
    this.#flat(payload.markings, materials.asphalt, RenderOrder.Markings);

    const side = BLOCK_SIZE / CELLS;
    payload.cells.forEach((c, i) => {
      const near = this.#add(c.near, materials.building);
      const far = this.#add(c.far, materials.building);
      if (near) {
        near.castShadow = true;
        near.visible = false;
      }
      this.#cells.push({
        minX: this.#origin.x + (i % CELLS) * side,
        minZ: this.#origin.z + Math.floor(i / CELLS) * side,
        near, far, detailed: false,
      });
    });
    this.#close(payload.trims, TRIM_CELLS, materials.building, true);
    this.#close(payload.kerbs, KERB_CELLS, materials.plain, false);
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
    for (const c of this.#cells) {
      const detailed = distanceToSquare(c, side, x, z) < (c.detailed ? DETAIL_KEEP_DISTANCE : DETAIL_DISTANCE);
      if (detailed === c.detailed) continue;
      c.detailed = detailed;
      if (c.near) c.near.visible = detailed;
      if (c.far) c.far.visible = !detailed;
    }
    for (const t of this.#trims) {
      t.mesh.visible = distanceToSquare(t, t.side, x, z) < (t.mesh.visible ? TRIM_KEEP_DISTANCE : TRIM_DISTANCE);
    }
  }

  dispose(): void {
    this.#group.removeFromParent();
    this.#group.traverse((o) => {
      if (o instanceof Mesh) (o.geometry as BufferGeometry).dispose();
    });
    this.#group.clear();
  }

  #flat(data: MeshData | null, material: Material, order: number): Mesh | null {
    const mesh = this.#add(data, material);
    if (mesh) mesh.renderOrder = order;
    return mesh;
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

  #close(cells: readonly (MeshData | null)[], perSide: number, material: Material, castShadow: boolean): void {
    const side = BLOCK_SIZE / perSide;
    cells.forEach((data, i) => {
      const mesh = this.#add(data, material);
      if (!mesh) return;
      mesh.castShadow = castShadow;
      mesh.visible = false;
      this.#trims.push({ side, minX: this.#origin.x + (i % perSide) * side, minZ: this.#origin.z + Math.floor(i / perSide) * side, mesh });
    });
  }
}

function distanceToSquare(at: { readonly minX: number; readonly minZ: number }, side: number, x: number, z: number): number {
  return Math.hypot(Math.max(at.minX - x, 0, x - at.minX - side), Math.max(at.minZ - z, 0, z - at.minZ - side));
}
