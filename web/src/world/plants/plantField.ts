import type { BufferGeometry, Camera, Scene, WebGLRenderer } from 'three';
import {
  BufferAttribute, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, Sphere, Vector3,
} from 'three';
import type { BlockIndex } from '../../contracts/geo';
import { blockOrigin } from '../../contracts/geo';
import type { PropBatch } from '../build/payload';
import type { PlantAssets } from './assets';
import { UNIT } from './assets';
import type { Photos } from './farPlants';
import { photograph } from './farPlants';
import type { PlantUniforms } from './materials';
import { farParts, litMaterial, plantParts, shadowMaterial } from './materials';
import { BLEND, MIDDLE, NEAR, SPREAD } from './shaders';
import { SPECIES, modelAt, scaleOf } from './species';

/** Plants stand in cells of this size, to find quickly which ones are close. */
const CELL = 32;
/** The lists of close plants are made anew after this many metres. */
const STEP = 2;
/** Cells this close are drawn wherever the camera looks, because of their shadows. */
const ALWAYS = 40;
const NEAR_END = NEAR + SPREAD + BLEND + STEP;
const MIDDLE_END = MIDDLE + SPREAD + BLEND + STEP;

interface Plant {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly model: string;
}

interface Cell {
  readonly sphere: Sphere;
  readonly plants: Plant[];
}

/** All copies of one model that are close enough for it. */
class Copies {
  readonly mesh: InstancedMesh;
  readonly #matrix = new Matrix4();
  readonly #turn = new Quaternion();
  readonly #at = new Vector3();
  readonly #size = new Vector3();
  #wanted: Plant[] = [];
  #shown: Plant[] = [];

  constructor(geometry: BufferGeometry, material: Mesh['material'], capacity: number) {
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  begin(): void {
    this.#wanted = [];
  }

  add(plant: Plant): void {
    if (this.#wanted.length < this.mesh.instanceMatrix.count) this.#wanted.push(plant);
  }

  /** Sends only what has changed to the graphics card. */
  finish(): void {
    const { mesh } = this, next = this.#wanted;
    let first = -1, last = -1;
    next.forEach((p, i) => {
      if (this.#shown[i] === p) return;
      if (first < 0) first = i;
      last = i;
      const size = p.scale * UNIT;
      mesh.setMatrixAt(i, this.#matrix.compose(this.#at.set(p.x, 0, p.z), this.#turn.setFromAxisAngle(UP, p.yaw), this.#size.set(size, size, size)));
    });
    this.#shown = next;
    mesh.count = next.length;
    mesh.visible = next.length > 0;
    if (first < 0) return;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(first * 16, (last - first + 1) * 16);
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Trees, bushes and flowers of the Ultra level: full models close by, simpler ones behind them, photos far away. */
export class PlantField {
  readonly #scene: Scene;
  readonly #photos: Photos;
  readonly #uniforms: PlantUniforms;
  readonly #blocks = new Map<object, readonly Cell[]>();
  readonly #near = new Map<string, Copies>();
  readonly #middle = new Map<string, Copies>();
  readonly #far: Mesh<InstancedBufferGeometry>;
  readonly #disposables: { dispose(): void }[] = [];
  readonly #frustum = new Frustum();
  readonly #matrix = new Matrix4();
  readonly #last = { x: Infinity, z: Infinity };
  #inView = 0;
  #blocksChanged = false;

  constructor(scene: Scene, renderer: WebGLRenderer, assets: PlantAssets, uniforms: PlantUniforms) {
    this.#scene = scene;
    this.#uniforms = uniforms;
    const species = [...new Set(Object.values(SPECIES))];
    this.#photos = photograph(renderer, assets, species);
    for (const s of species) {
      const simple = plantParts(uniforms, assets.leaves, s, false);
      const [near, middle, shadow] = [litMaterial(plantParts(uniforms, assets.leaves, s, true), true), litMaterial(simple, true), shadowMaterial(simple)];
      this.#disposables.push(near, middle, shadow);
      for (const name of s.models) {
        const full = new Copies(assets.geometries.get(`${name}_near`)!, near, 256);
        const less = new Copies(assets.geometries.get(`${name}_middle`)!, middle, 1024);
        less.mesh.castShadow = true;
        less.mesh.customDepthMaterial = shadow;
        this.#near.set(name, full);
        this.#middle.set(name, less);
        scene.add(full.mesh, less.mesh);
      }
    }
    this.#far = this.#makeFar();
  }

  add(owner: object, index: BlockIndex, batches: readonly { readonly kind: number; readonly items: PropBatch['items'] }[]): void {
    const origin = blockOrigin(index), cells = new Map<number, Cell>();
    for (const { kind, items } of batches) {
      const species = SPECIES[kind];
      if (!species) continue;
      for (let i = 0; i < items.length; i += 4) {
        const x = origin.x + items[i]!, z = origin.z + items[i + 1]!;
        const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), key = cx * 65536 + cz;
        let cell = cells.get(key);
        if (!cell) cells.set(key, (cell = { sphere: new Sphere(new Vector3((cx + 0.5) * CELL, 5, (cz + 0.5) * CELL), CELL * 0.71 + 12), plants: [] }));
        cell.plants.push({ x, z, yaw: items[i + 2]!, scale: scaleOf(species, items[i + 3]!), model: modelAt(species, x, z) });
      }
    }
    this.#blocks.set(owner, [...cells.values()]);
    this.#blocksChanged = true;
  }

  remove(owner: object): void {
    if (this.#blocks.delete(owner)) this.#blocksChanged = true;
  }

  /** Everything but the photos. */
  set modelsVisible(visible: boolean) {
    for (const { mesh } of [...this.#near.values(), ...this.#middle.values()]) mesh.visible = visible && mesh.count > 0;
  }

  update(camera: Camera, shadows: boolean): void {
    const { x, z } = this.#uniforms.uEye.value;
    this.#frustum.setFromProjectionMatrix(this.#matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const shown: Cell[] = [];
    let signature = 0, at = 0;
    for (const cells of this.#blocks.values()) {
      for (const cell of cells) {
        at++;
        const away = Math.hypot(cell.sphere.center.x - x, cell.sphere.center.z - z);
        if (away > MIDDLE_END + CELL) continue;
        if (away > ALWAYS && !this.#frustum.intersectsSphere(cell.sphere)) continue;
        shown.push(cell);
        signature = (Math.imul(signature, 31) + at) | 0;
      }
    }
    const moved = Math.hypot(this.#last.x - x, this.#last.z - z) > STEP;
    if (moved || signature !== this.#inView || this.#blocksChanged) {
      this.#inView = signature;
      if (moved) Object.assign(this.#last, { x, z });
      this.#fill(shown);
    }
    if (this.#blocksChanged) {
      this.#blocksChanged = false;
      this.#fillFar();
    }
    this.#far.castShadow = shadows;
  }

  dispose(): void {
    for (const { mesh } of [...this.#near.values(), ...this.#middle.values()]) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.#far.removeFromParent();
    this.#far.geometry.dispose();
    this.#photos.target.dispose();
    this.#disposables.forEach((d) => d.dispose());
    this.#blocks.clear();
  }

  #fill(cells: readonly Cell[]): void {
    const { x, z } = this.#last;
    for (const c of this.#near.values()) c.begin();
    for (const c of this.#middle.values()) c.begin();
    for (const { plants } of cells) {
      for (const p of plants) {
        const away = Math.hypot(p.x - x, p.z - z);
        if (away < NEAR_END) this.#near.get(p.model)!.add(p);
        if (away < MIDDLE_END) this.#middle.get(p.model)!.add(p);
      }
    }
    for (const c of this.#near.values()) c.finish();
    for (const c of this.#middle.values()) c.finish();
  }

  #makeFar(): Mesh<InstancedBufferGeometry> {
    const { target, boxes, rows } = this.#photos;
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = 0;
    const parts = farParts(this.#uniforms, { uPhotos: { value: target.textures[0] }, uNormals: { value: target.textures[1] }, uBoxes: { value: boxes } }, rows.size);
    const material = litMaterial(parts, true), shadow = shadowMaterial(parts);
    this.#disposables.push(material, shadow);
    const mesh = new Mesh(geometry, material);
    mesh.customDepthMaterial = shadow;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // None of them is close enough for the sharp map.
    let count = 0;
    mesh.onBeforeShadow = (_renderer, _object, _camera, shadowCamera) => {
      const { left, right } = shadowCamera as Camera & { left: number; right: number };
      count = geometry.instanceCount;
      if (right - left < 100) geometry.instanceCount = 0;
    };
    mesh.onAfterShadow = () => {
      geometry.instanceCount = count;
    };
    this.#scene.add(mesh);
    return mesh;
  }

  #fillFar(): void {
    const { geometry } = this.#far;
    let count = 0;
    for (const cells of this.#blocks.values()) for (const { plants } of cells) count += plants.length;
    const old = geometry.getAttribute('root') as InstancedBufferAttribute | undefined;
    if (!old || old.count < count) {
      const room = Math.ceil(count * 1.4) + 64;
      // three.js keeps the old buffers until the geometry goes.
      geometry.dispose();
      geometry.setAttribute('root', new InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(DynamicDrawUsage));
      geometry.setAttribute('look', new InstancedBufferAttribute(new Float32Array(room * 2), 2).setUsage(DynamicDrawUsage));
    }
    const root = geometry.getAttribute('root') as InstancedBufferAttribute, look = geometry.getAttribute('look') as InstancedBufferAttribute;
    let i = 0;
    for (const cells of this.#blocks.values()) {
      for (const { plants } of cells) {
        for (const p of plants) {
          root.setXYZW(i, p.x, 0, p.z, p.scale);
          look.setXY(i++, p.yaw, this.#photos.rows.get(p.model)!);
        }
      }
    }
    for (const a of [root, look]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * a.itemSize);
      a.needsUpdate = true;
    }
    geometry.instanceCount = count;
  }
}

const UP = new Vector3(0, 1, 0);
