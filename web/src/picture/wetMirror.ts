import type { IUniform, PerspectiveCamera, Scene, Texture, WebGLRenderer } from 'three';
import {
  DepthTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix3, Matrix4, Mesh, NearestFilter, PerspectiveCamera as Eye, Sprite, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Air, WetGround } from '../contracts/world';
import { COMPOSE } from './shaders';
import { pass } from './pass';

/** Compared with the screen. Water is never so still that more would show. */
const SCALE = 0.5;
/** What the mirror sees is on this layer. */
const MIRROR_LAYER = 6;
/** How many times brighter a lamp is than its picture, which has to be easy on the eye. */
const LAMPS = 45;
/** Below this the ground is nearly dry and mirrors nothing. */
const DRY = 0.02;

/**
 * What stands on wet ground, seen in it. The ground lies at y = 0 everywhere, so one more small picture from below serves all
 * puddles. The ground shader blurs it by reading its smaller levels. While it is dry this costs nothing.
 */
export class WetMirror {
  readonly #renderer: WebGLRenderer;
  readonly #scene: WebGLRenderTarget;
  readonly #hazy: WebGLRenderTarget;
  readonly #haze: ReturnType<typeof pass>;
  readonly #quad = new FullScreenQuad();
  readonly #eye = new Eye();
  readonly #size = new Vector2();

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
    const depth = new DepthTexture(1, 1, UnsignedIntType);
    depth.minFilter = depth.magFilter = NearestFilter;
    this.#scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthTexture: depth });
    this.#hazy = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true });
    this.#haze = pass(COMPOSE, {
      uDepth: { value: depth }, uView: { value: new Vector4() }, uScene: { value: this.#scene.texture }, uOpen: { value: null }, uRing: { value: null },
      uTurn: { value: new Matrix3() }, uHaze: { value: new Vector3() }, uOcclusion: { value: 0 }, uLamps: { value: 0 },
    });
    this.#eye.layers.set(MIRROR_LAYER);
    // Its place is set by hand.
    this.#eye.matrixAutoUpdate = false;
  }

  /** Call it right before the scene is drawn. */
  render(scene: Scene, camera: PerspectiveCamera, air: Air | null, ground: WetGround): void {
    if (ground.wetness < DRY) {
      ground.mirror(null, this.#size, 0);
      return;
    }
    const renderer = this.#renderer;
    renderer.getDrawingBufferSize(this.#size);
    const width = Math.ceil(this.#size.x * SCALE), height = Math.ceil(this.#size.y * SCALE);
    if (this.#scene.width !== width || this.#scene.height !== height) {
      this.#scene.setSize(width, height);
      this.#hazy.setSize(width, height);
    }
    const eye = this.#eye;
    camera.updateMatrixWorld();
    // Below the ground and upside down. The second turn keeps the front of things in front, and leaves the picture with its sides changed.
    eye.matrix.copy(BELOW).multiply(camera.matrixWorld).multiply(SIDES);
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    eye.near = camera.near;
    eye.far = camera.far;
    eye.updateMatrixWorld(true);
    choose(scene);

    const { shadowMap } = renderer, shadows = shadowMap.autoUpdate, clears = renderer.autoClear;
    // Those of the last frame.
    shadowMap.autoUpdate = false;
    ground.whileMirrored(() => {
      renderer.setRenderTarget(this.#scene);
      renderer.render(scene, eye);
    });
    shadowMap.autoUpdate = shadows;

    const u = this.#haze.uniforms as Record<string, IUniform>;
    const up = Math.tan((camera.getEffectiveFOV() * Math.PI) / 360);
    (u['uView']!.value as Vector4).set(up * camera.aspect, up, camera.near, camera.far);
    (u['uTurn']!.value as Matrix3).setFromMatrix4(eye.matrixWorld);
    (u['uHaze']!.value as Vector3).set(air?.near ?? 1e6, air?.far ?? 2e6, air?.thin ?? 0);
    u['uRing']!.value = air?.ring ?? null;
    u['uLamps']!.value = LAMPS * ground.darkness;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.#hazy);
    this.#quad.material = this.#haze;
    this.#quad.render(renderer);
    renderer.autoClear = clears;
    ground.mirror(this.#hazy.texture satisfies Texture, this.#size, Math.min(1, (ground.wetness - DRY) / 0.08));
  }

  dispose(): void {
    this.#scene.depthTexture?.dispose();
    this.#scene.dispose();
    this.#hazy.dispose();
    this.#haze.dispose();
    this.#quad.dispose();
  }
}

const BELOW = new Matrix4().makeScale(1, -1, 1);
const SIDES = new Matrix4().makeScale(-1, 1, 1);
/** The drawing order of the sky, see docs/spec.md. All that lies on the ground has a higher one below 0. */
const SKY_ORDER = -10;

/** The ground itself, light on it, drops and signs in the air are not mirrored. */
function choose(scene: Scene): void {
  scene.traverseVisible((o) => {
    let seen = true;
    if (o instanceof Mesh) {
      const material = Array.isArray(o.material) ? o.material[0]! : o.material;
      seen = o.renderOrder === SKY_ORDER || (o.renderOrder >= 0 && material.depthWrite && !material.transparent && o.userData['mirrored'] !== false);
    } else if (o instanceof Sprite || 'isPoints' in o || 'isLine' in o) seen = false;
    if (seen) o.layers.enable(MIRROR_LAYER);
    else o.layers.disable(MIRROR_LAYER);
  });
}
