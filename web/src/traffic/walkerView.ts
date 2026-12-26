import type { BufferGeometry, Scene } from 'three';
import {
  Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3,
} from 'three';
import { ContactShadows } from '../world/contactShadow';
import { box, cylinder, merge, part, taper } from './shapes';
import type { Walker } from './walkers';

/** People made of a few boxes. The vertex shader swings arms and legs, so all of them are two draw calls. */

/** Which way a limb swings. */
const Limb = { None: 0, LegLeft: 1, LegRight: 2, ArmLeft: 3, ArmRight: 4 } as const;
/** Colours that the shader replaces with the clothes of each person. */
const TOP = 0xff0000;
const BOTTOM = 0x00ff00;
const SKIN = 0xc18f6c;
const HAIR = 0x1f1712;
const SHOE = 0x1a1a1c;

function person(dress: boolean): BufferGeometry {
  const parts = [
    // Hips to shoulders, a little wider at the top.
    part(taper({ y: dress ? 0.98 : 0.86, w: 0.15, front: -0.1, back: 0.1 }, { y: 1.44, w: 0.21, front: -0.11, back: 0.11 }), TOP),
    part(cylinder(0.05, 0.06, 0.1, 6).translate(0, 1.48, 0), SKIN),
    part(taper({ y: 1.52, w: 0.075, front: -0.1, back: 0.08 }, { y: 1.72, w: 0.085, front: -0.09, back: 0.08 }), SKIN),
    part(taper({ y: 1.67, w: 0.096, front: -0.105, back: 0.11 }, { y: 1.81, w: 0.08, front: -0.08, back: 0.09 }), HAIR),
  ];
  for (const side of [-1, 1]) {
    const leg = side < 0 ? Limb.LegLeft : Limb.LegRight;
    const arm = side < 0 ? Limb.ArmLeft : Limb.ArmRight;
    parts.push(
      part(taper({ y: 0.06, w: 0.05, front: -0.06, back: 0.06 }, { y: 0.9, w: 0.075, front: -0.08, back: 0.08 }).translate(side * 0.09, 0, 0), dress ? SKIN : BOTTOM, leg),
      part(box(0.1, 0.08, 0.25, side * 0.09, 0.04, -0.04), SHOE, leg),
      part(taper({ y: 1.12, w: 0.045, front: -0.05, back: 0.05 }, { y: 1.42, w: 0.05, front: -0.06, back: 0.06 }).translate(side * 0.26, 0, 0), TOP, arm),
      part(taper({ y: 0.82, w: 0.035, front: -0.045, back: 0.035 }, { y: 1.12, w: 0.042, front: -0.05, back: 0.045 }).translate(side * 0.26, 0, 0), SKIN, arm),
    );
  }
  if (dress) parts.push(part(taper({ y: 1.42, w: 0.09, front: 0.06, back: 0.14 }, { y: 1.72, w: 0.097, front: 0, back: 0.115 }), HAIR));
  if (dress) parts.push(part(taper({ y: 0.32, w: 0.25, front: -0.22, back: 0.22 }, { y: 1.02, w: 0.155, front: -0.105, back: 0.105 }), BOTTOM));
  return merge(parts);
}

/** What it takes to draw a person. */
export type DrawnWalker = Pick<Walker, 'before' | 'now' | 'look' | 'vx' | 'vz'>;

export class WalkerView {
  readonly #scene: Scene;
  readonly #material = walkerMaterial();
  readonly #meshes: readonly InstancedMesh[];
  /** Walk cycle and how far limbs swing. */
  readonly #gait: readonly InstancedBufferAttribute[];
  readonly #bottoms: readonly InstancedBufferAttribute[];
  readonly #contacts: ContactShadows;
  readonly #matrix = new Matrix4();
  readonly #position = new Vector3();
  readonly #turn = new Quaternion();
  readonly #tilt = new Quaternion();
  readonly #scale = new Vector3();
  readonly #color = new Color();

  constructor(scene: Scene, capacity: number) {
    this.#scene = scene;
    this.#contacts = new ContactShadows(scene, capacity);
    this.#gait = [0, 1].map(() => new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(DynamicDrawUsage));
    this.#bottoms = [0, 1].map(() => new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage));
    this.#meshes = [person(false), person(true)].map((geometry, i) => {
      geometry.setAttribute('gait', this.#gait[i]!);
      geometry.setAttribute('bottom', this.#bottoms[i]!);
      const mesh = new InstancedMesh(geometry, this.#material, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, this.#color);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
  }

  update(walkers: readonly DrawnWalker[], alpha: number): void {
    const counts = [0, 0];
    let placed = 0;
    for (const { before: a, now: b, look, vx, vz } of walkers) {
      const mix = (from: number, to: number): number => from + (to - from) * alpha;
      const turn = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
      const fall = mix(a.fall, b.fall);
      this.#turn.setFromAxisAngle(UP, -(a.heading + turn * alpha));
      if (fall > 0) this.#turn.multiply(this.#tilt.setFromAxisAngle(RIGHT, (fall * Math.PI) / 2));
      this.#position.set(mix(a.x, b.x), 0.13 * fall, mix(a.z, b.z));
      this.#contacts.place(placed++, this.#position, this.#turn, 0.2, 0.17);
      const i = counts[look.shape]!++;
      const mesh = this.#meshes[look.shape]!;
      mesh.setMatrixAt(i, this.#matrix.compose(this.#position, this.#turn, this.#scale.setScalar(look.height)));
      mesh.setColorAt(i, this.#color.set(look.top));
      this.#color.set(look.bottom);
      this.#bottoms[look.shape]!.setXYZ(i, this.#color.r, this.#color.g, this.#color.b);
      const swing = fall > 0 ? 0.25 : Math.min(1, Math.hypot(vx, vz) / 1.4) * 0.55;
      this.#gait[look.shape]!.setXY(i, mix(a.stride, b.stride), swing);
    }
    this.#contacts.count = placed;
    this.#meshes.forEach((mesh, i) => {
      mesh.count = counts[i]!;
      mesh.visible = mesh.count > 0;
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!, this.#gait[i]!, this.#bottoms[i]!]) attribute.needsUpdate = true;
    });
  }

  dispose(): void {
    for (const mesh of this.#meshes) {
      this.#scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#contacts.dispose();
    this.#material.dispose();
  }
}

const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);

function walkerMaterial(): MeshLambertMaterial {
  // Flat shading takes normals from the final shape, so swinging limbs need no normals of their own.
  const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const swing = /* glsl */ `
    if (part > 0.5) {
      float side = part < 1.5 || part > 3.5 ? 1.0 : -1.0;
      float joint = part < 2.5 ? 0.9 : 1.4;
      float angle = sin(gait.x) * gait.y * side * (part < 2.5 ? 1.0 : 0.8);
      vec2 arm = vec2(transformed.y - joint, transformed.z);
      transformed.yz = vec2(joint, 0.0) + vec2(arm.x * cos(angle) - arm.y * sin(angle), arm.x * sin(angle) + arm.y * cos(angle));
    }`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float part;\nattribute vec2 gait;\nattribute vec3 bottom;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${swing}`)
      .replace(
        '#include <color_vertex>',
        `vColor.rgb = color.r > 0.99 && color.g < 0.01 ? instanceColor.rgb : color.g > 0.99 && color.r < 0.01 ? bottom : color.rgb;`,
      );
  };
  material.customProgramCacheKey = () => 'traffic-walker';
  return material;
}
