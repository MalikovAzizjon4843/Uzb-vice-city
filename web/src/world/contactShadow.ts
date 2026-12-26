import type { Object3D, Quaternion, Vector3 } from 'three';
import {
  DynamicDrawUsage, InstancedMesh, Matrix4, MultiplyBlending, PlaneGeometry, ShaderMaterial, UniformsLib, UniformsUtils, Vector3 as Vector,
} from 'three';
import { RenderOrder } from './materials';

/** How far the darkness reaches out from under a thing of this half size, metres. Less for a person than for a car. */
const SOFT = 'float softness(vec2 h) { return min(0.5, 1.4 * min(h.x, h.y)); }';

const VERTEX = /* glsl */ `
${SOFT}
varying vec2 vAt;
varying vec2 vHalf;
varying float vStrength;
#include <fog_pars_vertex>
void main() {
  mat4 model = modelMatrix * instanceMatrix;
  vHalf = vec2(length(model[0].xyz), length(model[2].xyz));
  vAt = position.xz * (vHalf + softness(vHalf));
  vec4 world = model * vec4(vAt.x / vHalf.x, 0.0, vAt.y / vHalf.y, 1.0);
  // It lies on the ground and gets fainter when the thing takes off or falls over.
  vStrength = (1.0 - smoothstep(0.05, 0.9, model[3].y)) * smoothstep(0.4, 0.9, normalize(model[1].xyz).y);
  world.y = 0.0;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */ `
${SOFT}
varying vec2 vAt;
varying vec2 vHalf;
varying float vStrength;
#include <fog_pars_fragment>
void main() {
  // Distance to the edge of a rounded rectangle, negative inside.
  float corner = min(0.35, min(vHalf.x, vHalf.y));
  vec2 q = abs(vAt) - vHalf + corner;
  float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
  float soft = softness(vHalf);
  float dark = 1.0 - smoothstep(-0.9 * soft, soft, edge);
  float haze = 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  gl_FragColor = vec4(vec3(1.0 - 0.72 * dark * dark * vStrength * haze), 1.0);
}`;

/**
 * The dark patch where things touch the ground and the sky cannot shine. The sun's shadow does not give it, and without
 * it cars seem to float, most of all under clouds. One draw call for all things of one owner.
 */
export class ContactShadows {
  readonly #mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  readonly #matrix = new Matrix4();
  readonly #scale = new Vector();

  constructor(parent: Object3D, capacity: number) {
    const material = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog]), vertexShader: VERTEX, fragmentShader: FRAGMENT, fog: true,
      // Painted like road markings, before everything that stands on the ground. A transparent one would come after.
      transparent: false, depthTest: false, depthWrite: false, blending: MultiplyBlending, premultipliedAlpha: true,
    });
    this.#mesh = new InstancedMesh(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, capacity);
    this.#mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.#mesh.renderOrder = RenderOrder.Contact;
    this.#mesh.frustumCulled = false;
    this.count = 0;
    parent.add(this.#mesh);
  }

  /** How many of the places are in use. */
  set count(count: number) {
    this.#mesh.count = count;
    this.#mesh.visible = count > 0;
    this.#mesh.instanceMatrix.needsUpdate = true;
  }

  /** In the frame of the parent. `position` is on the ground under the middle. */
  place(index: number, position: Vector3, turn: Quaternion, halfWidth: number, halfLength: number): void {
    this.#mesh.setMatrixAt(index, this.#matrix.compose(position, turn, this.#scale.set(halfWidth, 1, halfLength)));
  }

  dispose(): void {
    this.#mesh.removeFromParent();
    this.#mesh.geometry.dispose();
    this.#mesh.material.dispose();
    this.#mesh.dispose();
  }
}
