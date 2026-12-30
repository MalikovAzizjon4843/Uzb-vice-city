import type { BufferGeometry, Camera, Scene } from 'three';
import { DynamicDrawUsage, Frustum, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3 } from 'three';
import type { BlockIndex } from '../contracts/geo';
import { blockOrigin } from '../contracts/geo';
import { BLOCK_SIZE } from '../contracts/units';
import type { PropBatch } from './build/payload';
import { PROP_CELLS, PropKind, isTree, keptOf } from './build/payload';
import type { WorldMaterials } from './materials';
import { UP } from './materials';
import type { PropGeometries } from './propGeometry';

const CELL = BLOCK_SIZE / PROP_CELLS;
/** Cells this close are drawn wherever the camera looks: their shadows can fall into the picture. */
const ALWAYS = 30;
/** Around the middle of a cell. Leaves room for crowns and for what the camera turns in one frame. */
const CELL_RADIUS = CELL * 0.71 + 10;
/** So that a cell on the limit does not flip between two models. */
const HYSTERESIS = 10;

interface Cell {
  readonly minX: number;
  readonly minZ: number;
  readonly sphere: Sphere;
  readonly groups: readonly { readonly kind: PropKind; readonly matrices: Float32Array; readonly count: number }[];
  /** Level of detail of each kind at the last frame. */
  readonly tiers: Int8Array;
}

/** All copies of one model at one level of detail. */
class Copies {
  readonly mesh: InstancedMesh;
  #used = 0;

  constructor(geometry: BufferGeometry, materials: WorldMaterials, wideShadow: boolean, capacity: number) {
    this.mesh = new InstancedMesh(geometry, materials.prop, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    if (!wideShadow) return;
    // Too far away for the sharp shadow map, so there is nothing to draw into it.
    this.mesh.onBeforeShadow = (_renderer, _object, _camera, shadowCamera) => {
      this.mesh.count = isSharp(shadowCamera) ? 0 : this.#used;
    };
    this.mesh.onAfterShadow = () => {
      this.mesh.count = this.#used;
    };
  }

  get used(): number {
    return this.#used;
  }

  isFull(more: number): boolean {
    return this.#used + more > this.mesh.instanceMatrix.count;
  }

  begin(): void {
    this.#used = 0;
  }

  add(matrices: Float32Array, count: number): void {
    (this.mesh.instanceMatrix.array as Float32Array).set(matrices.subarray(0, count * 16), this.#used * 16);
    this.#used += count;
  }

  finish(): void {
    this.mesh.count = this.#used;
    this.mesh.visible = this.#used > 0;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.#used * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** The sharp map covers less than a hundred metres, see sunShadow.ts. */
function isSharp(camera: Camera): boolean {
  const { left, right } = camera as Camera & { left: number; right: number };
  return right - left < 100;
}

/** How much of what stands around is drawn, see contracts/quality.ts. */
export interface PropDetail {
  /** Share of all trees. */
  readonly trees: number;
  /** Factor on every distance. */
  readonly distance: number;
  readonly shadows: boolean;
  /** Trees are drawn by plants/ instead. */
  readonly hideTrees: boolean;
}

/**
 * Trees, lamps, fences and the like of all loaded blocks. Each model is one instanced mesh for the whole city, filled anew
 * whenever other groups come into view, so the number of draw calls does not grow with the number of blocks.
 */
export class PropField {
  readonly #scene: Scene;
  readonly #materials: WorldMaterials;
  readonly #models: PropGeometries;
  readonly #blocks = new Map<object, readonly Cell[]>();
  readonly #copies = new Map<number, Copies>();
  readonly #frustum = new Frustum();
  readonly #matrix = new Matrix4();
  /** What was drawn last, to leave the buffers alone while nothing changes. */
  #signature = -1;
  #version = 0;

  constructor(scene: Scene, materials: WorldMaterials, models: PropGeometries) {
    this.#scene = scene;
    this.#materials = materials;
    this.#models = models;
  }

  add(owner: object, index: BlockIndex, batches: readonly PropBatch[]): void {
    this.#blocks.set(owner, cellsOf(index, batches));
    this.#version++;
  }

  remove(owner: object): void {
    if (this.#blocks.delete(owner)) this.#version++;
  }

  update(camera: Camera, x: number, z: number, detail: PropDetail): void {
    this.#frustum.setFromProjectionMatrix(this.#matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const shown: Cell['groups'][number][] = [], tiers: number[] = [];
    let signature = this.#version * 31 + detail.trees * 1000 + (detail.shadows ? 7 : 0) + (detail.hideTrees ? 13 : 0);
    let at = 0;
    for (const cells of this.#blocks.values()) {
      for (const cell of cells) {
        at++;
        const distance = Math.hypot(
          Math.max(cell.minX - x, 0, x - cell.minX - CELL), Math.max(cell.minZ - z, 0, z - cell.minZ - CELL),
        );
        const inView = distance < ALWAYS || this.#frustum.intersectsSphere(cell.sphere);
        cell.groups.forEach((group, i) => {
          const { reaches } = this.#models.of[group.kind];
          let tier = 0;
          while (tier < reaches.length && distance > reaches[tier]! * detail.distance + (cell.tiers[i]! <= tier ? HYSTERESIS : 0)) tier++;
          cell.tiers[i] = tier;
          if (!inView || tier === reaches.length || (detail.hideTrees && isTree(group.kind))) return;
          shown.push(group);
          tiers.push(tier);
          signature = (Math.imul(signature, 31) + at * 40 + i * 4 + tier) | 0;
        });
      }
    }
    if (signature === this.#signature) return;
    this.#signature = signature;

    for (const c of this.#copies.values()) c.begin();
    shown.forEach(({ kind, matrices, count }, i) => {
      const kept = isTree(kind) ? keptOf(count, detail.trees) : count;
      this.#room(kind, tiers[i]!, kept).add(matrices, kept);
    });
    for (const [key, c] of this.#copies) {
      c.finish();
      c.mesh.castShadow = detail.shadows && this.#models.of[(key >> 2) as PropKind].casts[key & 3]!;
    }
  }

  dispose(): void {
    for (const { mesh } of this.#copies.values()) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.#copies.clear();
    this.#blocks.clear();
  }

  #room(kind: PropKind, tier: number, more: number): Copies {
    const key = kind * 4 + tier;
    const old = this.#copies.get(key);
    if (old && !old.isFull(more)) return old;
    const model = this.#models.of[kind];
    const used = old ? old.mesh.instanceMatrix.count : 0;
    const next = new Copies(model.tiers[tier]!, this.#materials, tier > 0, Math.max(64, used * 2, (used + more) * 1.5) | 0);
    if (old) {
      // What this frame has already put in.
      next.add(old.mesh.instanceMatrix.array as Float32Array, old.used);
      old.mesh.removeFromParent();
      old.mesh.dispose();
    }
    this.#copies.set(key, next);
    this.#scene.add(next.mesh);
    return next;
  }
}

function cellsOf(index: BlockIndex, batches: readonly PropBatch[]): Cell[] {
  const origin = blockOrigin(index);
  const matrix = new Matrix4(), position = new Vector3(), turn = new Quaternion(), scale = new Vector3();
  const cells: Cell[] = [];
  for (let c = 0; c < PROP_CELLS ** 2; c++) {
    const groups = batches.flatMap(({ kind, items, starts }) => {
      const from = starts[c]!, count = starts[c + 1]! - from;
      if (count === 0) return [];
      const matrices = new Float32Array(count * 16);
      for (let i = 0; i < count; i++) {
        const [x, z, yaw, s] = items.subarray((from + i) * 4) as unknown as [number, number, number, number];
        position.set(origin.x + x, 0, origin.z + z);
        if (kind === PropKind.Fence) scale.set(s, 1, 1);
        else scale.setScalar(s);
        matrix.compose(position, turn.setFromAxisAngle(UP, yaw), scale).toArray(matrices, i * 16);
      }
      return [{ kind, matrices, count }];
    });
    if (groups.length === 0) continue;
    const minX = origin.x + (c % PROP_CELLS) * CELL, minZ = origin.z + Math.floor(c / PROP_CELLS) * CELL;
    const sphere = new Sphere(new Vector3(minX + CELL / 2, 5, minZ + CELL / 2), CELL_RADIUS);
    cells.push({ minX, minZ, sphere, groups, tiers: new Int8Array(groups.length).fill(3) });
  }
  return cells;
}
