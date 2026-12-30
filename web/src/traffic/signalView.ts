import type { Collider, World } from '@dimforge/rapier3d-compat';
import type { BufferGeometry, Material, Scene } from 'three';
import {
  DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3,
} from 'three';
import type { Rapier } from '../contracts/game';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import { headingOf, headingToYaw } from '../contracts/geo';
import type { WorldApi } from '../contracts/world';
import { PAINT_CODE } from '../contracts/world';
import type { Crosswalk } from './walkPaths';
import type { Arm, RoadGraph } from './roadGraph';
import { hasTraffic, lanesIn } from './roadGraph';
import { box, cylinder, merge, part } from './shapes';
import type { SignalApproach } from './signals';
import { lightAt } from './signals';

/** Poles with lamps, stop lines and the stripes of pedestrian crossings at lights. */

const VIEW_RANGE = 420;
/** The player has to move this far before the nearest poles are chosen again. */
const REFRESH_DISTANCE = 60;
const MAX_POLES = 160;
const MAX_STRIPES = 2400;
/** Roads with this many lanes in one direction get a second head above the road. */
const ARM_LANES = 2;
/** Above the asphalt layers of the world module. */
const PAINT_ORDER = -6;
const STRIPE = 0.5;
const ZEBRA_LENGTH = 3;

const Part = { Plain: 0, Red: 1, Yellow: 2, Green: 3 } as const;

/** Faces -Z: the driver sees it while driving towards +Z. */
function head(x: number, y: number): BufferGeometry[] {
  const lamp = (dy: number, color: number, id: number): BufferGeometry[] => [
    part(cylinder(0.13, 0.13, 0.04, 12).rotateX(Math.PI / 2).translate(x, y + dy, -0.17), color, id),
    part(box(0.3, 0.03, 0.16, x, y + dy + 0.15, -0.23), 0x15171a),
  ];
  return [
    part(box(0.38, 1.12, 0.3, x, y, 0), 0x1d2023),
    ...lamp(0.35, 0xff0a06, Part.Red), ...lamp(0, 0xffa000, Part.Yellow), ...lamp(-0.35, 0x24e07a, Part.Green),
  ];
}

const pole = (): BufferGeometry => part(cylinder(0.08, 0.11, 4.4, 7, true).translate(0, 2.2, 0), 0x6f757a);
/** The arm reaches over the road, to the left of the driver, which is +X seen from the front. */
const simplePole = (): BufferGeometry => merge([pole(), ...head(0, 3.6)]);
const armPole = (): BufferGeometry =>
  merge([
    part(cylinder(0.1, 0.14, 6.2, 7, true).translate(0, 3.1, 0), 0x6f757a), ...head(0, 3.4),
    part(box(4.6, 0.12, 0.12, 2.3, 6.1, 0), 0x6f757a), ...head(4.2, 5.7),
  ]);

interface Pole {
  readonly approach: SignalApproach;
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly tall: boolean;
}

export class SignalView {
  readonly #scene: Scene;
  readonly #rapier: Rapier;
  readonly #physics: World;
  readonly #world: WorldApi;
  readonly #material: MeshLambertMaterial;
  readonly #paint: MeshLambertMaterial;
  /** Simple poles, then poles with an arm. */
  readonly #meshes: readonly InstancedMesh[];
  readonly #lamps: readonly InstancedBufferAttribute[];
  readonly #stripes: InstancedMesh<PlaneGeometry, Material>;
  readonly #shown: Pole[][] = [[], []];
  #colliders: Collider[] = [];
  #at: { x: number; z: number; version: number } | null = null;

  constructor(scene: Scene, rapier: Rapier, physics: World, world: WorldApi) {
    this.#scene = scene;
    this.#rapier = rapier;
    this.#physics = physics;
    this.#world = world;
    this.#material = lampMaterial();
    this.#lamps = [0, 1].map(() => new InstancedBufferAttribute(new Float32Array(MAX_POLES * 3), 3).setUsage(DynamicDrawUsage));
    this.#meshes = [simplePole(), armPole()].map((geometry, i) => {
      geometry.setAttribute('lamps', this.#lamps[i]!);
      const mesh = new InstancedMesh(geometry, this.#material, MAX_POLES);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
    this.#paint = new MeshLambertMaterial({ color: 0xcfcfc8, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false });
    // Opaque objects are drawn first in three.js, so a transparent one would end up on top of cars.
    this.#paint.transparent = false;
    this.#stripes = new InstancedMesh<PlaneGeometry, Material>(paintSquare(), this.#paint, MAX_STRIPES);
    this.#stripes.renderOrder = PAINT_ORDER;
    this.#stripes.receiveShadow = true;
    this.#stripes.frustumCulled = false;
    this.#stripes.count = 0;
    scene.add(this.#stripes);
  }

  update(graph: RoadGraph, crosswalks: (arm: Arm) => Crosswalk | null, x: number, z: number, time: number): void {
    if (!this.#at || this.#at.version !== graph.version || Math.hypot(this.#at.x - x, this.#at.z - z) > REFRESH_DISTANCE) {
      this.#at = { x, z, version: graph.version };
      this.#place(graph, crosswalks, x, z);
    }
    this.#stripes.material = this.#world.roadPaint ?? this.#paint;
    this.#shown.forEach((poles, k) => {
      const lamps = this.#lamps[k]!;
      poles.forEach(({ approach }, i) => {
        const { light, left } = lightAt(approach.plan, approach.phase, time);
        const green = light === 'green' || (light === 'greenBlink' && left % 1 > 0.5);
        lamps.setXYZ(i, light === 'red' || light === 'redYellow' ? 1 : 0, light === 'yellow' || light === 'redYellow' ? 1 : 0, green ? 1 : 0);
      });
      lamps.needsUpdate = true;
    });
  }

  dispose(): void {
    this.#removeColliders();
    for (const mesh of [...this.#meshes, this.#stripes]) {
      this.#scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#material.dispose();
    this.#paint.dispose();
  }

  #place(graph: RoadGraph, crosswalks: (arm: Arm) => Crosswalk | null, x: number, z: number): void {
    const near = graph.approaches
      .map((approach) => ({ approach, distance: Math.hypot(approach.arm.node.x - x, approach.arm.node.z - z) }))
      .filter((a) => a.distance < VIEW_RANGE)
      .sort((a, b) => a.distance - b.distance);

    this.#removeColliders();
    this.#shown.forEach((list) => void (list.length = 0));
    const matrix = new Matrix4(), position = new Vector3(), turn = new Quaternion(), scale = new Vector3(1, 1, 1);
    const up = new Vector3(0, 1, 0);
    let stripes = 0;
    const paint = (px: number, pz: number, heading: number, width: number, length: number): void => {
      if (stripes >= MAX_STRIPES) return;
      turn.setFromAxisAngle(up, headingToYaw(heading));
      this.#stripes.setMatrixAt(stripes++, matrix.compose(position.set(px, 0, pz), turn, scale.set(width, 1, length)));
    };

    for (const { approach } of near) {
      const { arm } = approach;
      const lanes = lanesIn(arm);
      if (lanes.length === 0) continue;
      const ends = lanes.map((l) => l.path.at(l.path.length, { x: 0, z: 0, dx: 0, dz: 0 }));
      const outer = ends.at(-1)!, inner = ends[0]!;
      const half = lanes[0]!.width / 2;
      const heading = headingOf(outer.dx, outer.dz);
      // Right of the direction of travel is (-dz, dx).
      paint((outer.x + inner.x) / 2, (outer.z + inner.z) / 2, heading, lanes.length * half * 2 - 0.3, 0.4);
      this.#paintZebra(arm, crosswalks(arm), paint);

      const tall = lanes.length >= ARM_LANES;
      const list = this.#shown[tall ? 1 : 0]!;
      const at = this.#freePlace(outer.x - outer.dz * (half + 0.8), outer.z + outer.dx * (half + 0.8), outer.dx, outer.dz);
      if (at && list.length < MAX_POLES) list.push({ approach, ...at, heading, tall });
    }

    const mesh = this.#meshes;
    scale.set(1, 1, 1);
    this.#shown.forEach((poles, k) => {
      poles.forEach((p, i) => {
        // Models face -Z, and the light faces the drivers.
        turn.setFromAxisAngle(up, headingToYaw(p.heading + Math.PI));
        mesh[k]!.setMatrixAt(i, matrix.compose(position.set(p.x, 0, p.z), turn, scale));
        const desc = this.#rapier.ColliderDesc.cylinder(2.2, 0.12)
          .setTranslation(p.x, 2.2, p.z)
          .setCollisionGroups(collisionGroups(CollisionGroup.Prop, 0xffff));
        this.#colliders.push(this.#physics.createCollider(desc));
      });
      mesh[k]!.count = poles.length;
      mesh[k]!.visible = poles.length > 0;
      mesh[k]!.instanceMatrix.needsUpdate = true;
    });
    this.#stripes.count = stripes;
    this.#stripes.visible = stripes > 0;
    this.#stripes.instanceMatrix.needsUpdate = true;
  }

  /** The world module already paints crossings that the map has. */
  #paintZebra(arm: Arm, walk: Crosswalk | null, paint: (x: number, z: number, heading: number, width: number, length: number) => void): void {
    if (!walk || arm.node.crossing || arm.node.crossingNearby) return;
    const dx = walk.bx - walk.ax, dz = walk.bz - walk.az;
    const length = Math.hypot(dx, dz);
    const heading = headingOf(arm.dx, arm.dz);
    const half = arm.edge.road.width / 2 - 0.25;
    for (let d = STRIPE; d < length; d += STRIPE * 2) {
      const x = walk.ax + (dx * d) / length, z = walk.az + (dz * d) / length;
      // Only between the kerbs.
      const across = (x - arm.node.x) * -arm.dz + (z - arm.node.z) * arm.dx;
      if (Math.abs(across) < half) paint(x, z, heading, STRIPE, ZEBRA_LENGTH);
    }
  }

  /** Steps back from the junction while the place is on another road. Null when there is none. */
  #freePlace(x: number, z: number, dx: number, dz: number): { x: number; z: number } | null {
    for (let back = 0; back <= 6; back += 2) {
      const px = x - dx * back, pz = z - dz * back;
      const hit = this.#world.nearestRoad(px, pz, 25);
      if (!hit || !hasTraffic(hit.road) || hit.distance > hit.road.width / 2 + 0.3) return { x: px, z: pz };
    }
    return null;
  }

  #removeColliders(): void {
    for (const c of this.#colliders) this.#physics.removeCollider(c, false);
    this.#colliders = [];
  }
}

function paintSquare(): PlaneGeometry {
  const square = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), at = square.getAttribute('position');
  const four = (each: (i: number) => number[]): Float32BufferAttribute => new Float32BufferAttribute([0, 1, 2, 3].flatMap(each), 4);
  square.setAttribute('color', four(() => [1, 1, 1, 1]));
  square.setAttribute('detail', four((i) => [at.getX(i), 0, 0, PAINT_CODE]));
  return square;
}

function lampMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float part;\nattribute vec3 lamps;\nvarying float vGlow;')
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        float on = part < 0.5 ? -1.0 : part < 1.5 ? lamps.x : part < 2.5 ? lamps.y : lamps.z;
        if (on > -0.5) vColor.rgb *= 0.12 + 0.6 * on;
        vGlow = max(on, 0.0) * 1.5;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow;');
  };
  material.customProgramCacheKey = () => 'traffic-signal';
  return material;
}
