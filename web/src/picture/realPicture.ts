import type { IUniform, PerspectiveCamera, RawShaderMaterial, Scene, Texture, WebGLRenderer } from 'three';
import {
  AdditiveBlending, DepthStencilFormat, DepthTexture, HalfFloatType, LinearFilter, Matrix3, NearestFilter, RGFormat, UnsignedInt248Type, Vector2, Vector3,
  Vector4, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { WorldApi } from '../contracts/world';
import { pass } from './pass';
import { BLOOM_DOWN, BLOOM_UP, COMPOSE, FINISH, OCCLUSION, OCCLUSION_BLUR } from './shaders';
import { WetMirror } from './wetMirror';

/** Samples for smooth edges. */
const SAMPLES = 4;
/** Each is half as big as the one before. */
const BLOOM_LEVELS = 6;

/** Runs a part of the frame and may take its time on the graphics card, see debug/gpuClock.ts. */
export type Measure = (label: string, draw: () => void) => void;

/** What can be switched off to see what it costs and what it does. */
export interface Effects {
  occlusion: number;
  /** Share of the glow in the picture. */
  glow: number;
}

/**
 * The picture of the Ultra level. The scene is drawn as light without an upper limit. Then come occlusion, haze, glow, colours
 * and tone mapping. Its buffers exist only while the level is in use.
 */
export class RealPicture {
  readonly effects: Effects = { occlusion: 0.9, glow: 0.05 };
  readonly #renderer: WebGLRenderer;
  readonly #size = new Vector2();
  readonly #quad = new FullScreenQuad();
  readonly #mirror: WetMirror;
  readonly #scene: WebGLRenderTarget;
  readonly #lit: WebGLRenderTarget;
  readonly #open: WebGLRenderTarget;
  readonly #openSoft: WebGLRenderTarget;
  readonly #glow: readonly WebGLRenderTarget[];
  readonly #occlusion: RawShaderMaterial;
  readonly #blur: RawShaderMaterial;
  readonly #compose: RawShaderMaterial;
  readonly #down: RawShaderMaterial;
  readonly #up: RawShaderMaterial;
  readonly finish: RawShaderMaterial;

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
    this.#mirror = new WetMirror(renderer);
    const light = { type: HalfFloatType, depthBuffer: false } as const;
    const depth = new DepthTexture(1, 1, UnsignedInt248Type);
    depth.format = DepthStencilFormat;
    depth.minFilter = depth.magFilter = NearestFilter;
    this.#scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: SAMPLES, depthTexture: depth, stencilBuffer: true, resolveStencilBuffer: false });
    this.#lit = new WebGLRenderTarget(1, 1, light);
    const open = { ...light, format: RGFormat, minFilter: NearestFilter, magFilter: NearestFilter } as const;
    this.#open = new WebGLRenderTarget(1, 1, open);
    this.#openSoft = new WebGLRenderTarget(1, 1, open);
    this.#glow = Array.from({ length: BLOOM_LEVELS }, () => new WebGLRenderTarget(1, 1, { ...light, minFilter: LinearFilter, magFilter: LinearFilter }));

    const view = { value: new Vector4() }, from = { value: depth };
    this.#occlusion = pass(OCCLUSION, { uDepth: from, uView: view, uSize: { value: new Vector2() }, uReach: { value: 1.8 } });
    this.#blur = pass(OCCLUSION_BLUR, { uOpen: { value: this.#open.texture } });
    this.#compose = pass(COMPOSE, {
      uDepth: from, uView: view, uScene: { value: this.#scene.texture }, uOpen: { value: this.#openSoft.texture }, uRing: { value: null },
      uTurn: { value: new Matrix3() }, uHaze: { value: new Vector3() }, uOcclusion: { value: 0 }, uLamps: { value: 0 },
    });
    this.#down = pass(BLOOM_DOWN, { uFrom: { value: null }, uFirst: { value: false } });
    this.#up = pass(BLOOM_UP, { uFrom: { value: null } });
    this.#up.blending = AdditiveBlending;
    this.finish = pass(FINISH, {
      uLight: { value: this.#lit.texture }, uGlow: { value: this.#glow[0]!.texture }, uGlowShare: { value: 0 }, uExposure: { value: 1 },
      ...grade(),
    });
  }

  render(scene: Scene, camera: PerspectiveCamera, { air, wetGround }: Pick<WorldApi, 'air' | 'wetGround'>, measure: Measure): void {
    const renderer = this.#renderer;
    const { effects } = this;
    this.#fit();
    const clears = renderer.autoClear;
    if (wetGround) measure('Mirror', () => this.#mirror.render(scene, camera, air, wetGround));
    measure('Scene', () => {
      renderer.setRenderTarget(this.#scene);
      renderer.render(scene, camera);
    });
    // Every pass fills its whole target.
    renderer.autoClear = false;
    const up = Math.tan((camera.getEffectiveFOV() * Math.PI) / 360);
    (this.#occlusion.uniforms['uView']!.value as Vector4).set(up * camera.aspect, up, camera.near, camera.far);
    if (effects.occlusion > 0) {
      measure('AO', () => {
        this.#draw(this.#occlusion, this.#open);
        this.#draw(this.#blur, this.#openSoft);
      });
    }
    measure('Haze', () => {
      const u = this.#compose.uniforms;
      u['uOcclusion']!.value = effects.occlusion;
      (u['uTurn']!.value as Matrix3).setFromMatrix4(camera.matrixWorld);
      (u['uHaze']!.value as Vector3).set(air?.near ?? 1e6, air?.far ?? 2e6, air?.thin ?? 0);
      u['uRing']!.value = air?.ring ?? null;
      this.#draw(this.#compose, this.#lit);
    });
    if (effects.glow > 0) measure('Bloom', () => this.#drawGlow());
    measure('Grade', () => {
      const u = this.finish.uniforms;
      u['uGlowShare']!.value = effects.glow;
      u['uExposure']!.value = renderer.toneMappingExposure;
      this.#draw(this.finish, null);
    });
    renderer.autoClear = clears;
  }

  dispose(): void {
    this.#mirror.dispose();
    for (const t of [this.#scene, this.#lit, this.#open, this.#openSoft, ...this.#glow]) t.dispose();
    this.#scene.depthTexture?.dispose();
    for (const m of [this.#occlusion, this.#blur, this.#compose, this.#down, this.#up, this.finish]) m.dispose();
    this.#quad.dispose();
  }

  #fit(): void {
    const { x: width, y: height } = this.#renderer.getDrawingBufferSize(this.#size);
    if (this.#scene.width === width && this.#scene.height === height) return;
    this.#scene.setSize(width, height);
    this.#lit.setSize(width, height);
    const half = [Math.ceil(width / 2), Math.ceil(height / 2)] as const;
    this.#open.setSize(...half);
    this.#openSoft.setSize(...half);
    (this.#occlusion.uniforms['uSize']!.value as Vector2).set(...half);
    this.#glow.forEach((t, i) => t.setSize(Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1))));
  }

  #drawGlow(): void {
    let from: Texture = this.#lit.texture;
    this.#glow.forEach((target, i) => {
      this.#down.uniforms['uFrom']!.value = from;
      this.#down.uniforms['uFirst']!.value = i === 0;
      this.#draw(this.#down, target);
      from = target.texture;
    });
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      this.#up.uniforms['uFrom']!.value = this.#glow[i]!.texture;
      this.#draw(this.#up, this.#glow[i - 1]!);
    }
  }

  #draw(material: RawShaderMaterial, target: WebGLRenderTarget | null): void {
    this.#renderer.setRenderTarget(target);
    this.#quad.material = material;
    this.#quad.render(this.#renderer);
  }
}

/** Colours of the finished picture. A first setting by eye: warm lights, shadows a little cool. */
function grade(): Record<string, IUniform> {
  return {
    uGain: { value: new Vector3(1, 0.985, 0.955) },
    uLift: { value: new Vector3(0, 0.001, 0.003) },
    uGamma: { value: new Vector3(1, 1, 1) },
    uSaturation: { value: 1 },
    uVignette: { value: 0.28 },
  };
}
