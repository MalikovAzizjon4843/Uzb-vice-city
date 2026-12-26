import type { WebGLRenderer } from 'three';
import {
  Camera, Color, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Vector3, WebGLCubeRenderTarget,
} from 'three';

const SIZE = 128;
/** Seconds between two pictures. Light changes slowly. */
const PAUSE = 0.5;

const VERTEX = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform int uFace;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uDarkness;
varying vec2 vAt;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  // How OpenGL lays out the faces of a cube.
  vec3 d = uFace == 0 ? vec3(1.0, -vAt.y, -vAt.x) : uFace == 1 ? vec3(-1.0, -vAt.y, vAt.x)
    : uFace == 2 ? vec3(vAt.x, 1.0, vAt.y) : uFace == 3 ? vec3(vAt.x, -1.0, -vAt.y)
    : uFace == 4 ? vec3(vAt.x, -vAt.y, 1.0) : vec3(-vAt.x, -vAt.y, -1.0);
  d = normalize(d);
  vec3 sky = mix(uHorizon, uTop, smoothstep(0.05, 0.75, d.y));
  float sun = max(dot(d, uSun), 0.0);
  sky += uSunColor * (pow(sun, 700.0) * 14.0 + pow(sun, 20.0) * 0.35);
  // A street: houses of different height around, asphalt below.
  float turn = atan(d.z, d.x) * 5.0929582;
  float house = floor(turn);
  float height = 0.1 + 0.16 * hash(vec2(house, 3.0)) * (0.4 + 0.6 * abs(d.x));
  vec3 wall = uHorizon * mix(0.3, 0.55, hash(vec2(house, 8.0)));
  vec2 cell = vec2(floor(turn * 5.0), floor(d.y * 30.0));
  float lit = step(0.72, hash(cell)) * uDarkness;
  wall = mix(wall * mix(1.0, 0.6, uDarkness), vec3(1.0, 0.68, 0.32) * 0.9, lit);
  // A row of street lamps at night.
  float lamp = smoothstep(0.16, 0.05, length(vec2(fract(turn * 0.75) - 0.5, (d.y - 0.36) * 6.0)));
  vec3 color = mix(wall, sky, smoothstep(height - 0.01, height + 0.01, d.y));
  color += vec3(1.0, 0.72, 0.4) * lamp * uDarkness * 5.0;
  color = mix(uGround * (0.75 + 0.25 * smoothstep(-0.5, 0.0, d.y)), color, smoothstep(-0.02, 0.01, d.y));
  gl_FragColor = vec4(color, 1.0);
}`;

export interface Surroundings {
  readonly top: Color;
  readonly horizon: Color;
  /** Towards the sun. */
  readonly sun: Vector3;
  readonly sunColor: Color;
  /** 0..1 */
  readonly darkness: number;
}

/**
 * One small picture of the sky and a made-up street all around, for whatever is shiny. Its smaller levels are blurred
 * enough to serve rough surfaces. One face a frame, so it costs next to nothing.
 */
export class SkyReflections {
  readonly #renderer: WebGLRenderer;
  readonly #target = new WebGLCubeRenderTarget(SIZE, {
    type: HalfFloatType, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false,
  });
  readonly #material = new ShaderMaterial({
    uniforms: {
      uFace: { value: 0 }, uTop: { value: new Color() }, uHorizon: { value: new Color() }, uGround: { value: new Color() },
      uSun: { value: new Vector3(0, 1, 0) }, uSunColor: { value: new Color() }, uDarkness: { value: 0 },
    },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false, toneMapped: false,
  });
  readonly #mesh = new Mesh(new PlaneGeometry(2, 2), this.#material);
  readonly #camera = new Camera();
  #face = 0;
  #wait = 0;

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
    this.#mesh.frustumCulled = false;
  }

  get texture(): WebGLCubeRenderTarget['texture'] {
    return this.#target.texture;
  }

  /** All six faces at once, for the start. */
  paint(around: Surroundings): void {
    this.#face = 0;
    this.#read(around);
    for (let i = 0; i < 6; i++) this.#paintFace();
  }

  /** Call it every frame, outside of the picture that is being drawn. */
  update(frameDt: number, around: Surroundings): void {
    if (this.#face === 0) {
      this.#wait -= frameDt;
      if (this.#wait > 0) return;
      this.#wait = PAUSE;
      this.#read(around);
    }
    this.#paintFace();
  }

  dispose(): void {
    this.#target.dispose();
    this.#material.dispose();
    this.#mesh.geometry.dispose();
  }

  #read({ top, horizon, sun, sunColor, darkness }: Surroundings): void {
    const u = this.#material.uniforms;
    // The sky of the game is painted in final colours. As a light it is brighter.
    const strength = 1.1;
    u['uTop']!.value.copy(top).multiplyScalar(strength);
    u['uHorizon']!.value.copy(horizon).multiplyScalar(strength);
    u['uGround']!.value.copy(horizon).multiplyScalar(0.28).lerp(ASPHALT, 0.4 * (1 - darkness));
    u['uSun']!.value.copy(sun);
    u['uSunColor']!.value.copy(sunColor).multiplyScalar(1 - darkness);
    u['uDarkness']!.value = darkness;
  }

  #paintFace(): void {
    const renderer = this.#renderer;
    const before = renderer.getRenderTarget();
    this.#material.uniforms['uFace']!.value = this.#face;
    // The smaller levels are made once, from all six.
    this.#target.texture.generateMipmaps = this.#face === 5;
    renderer.setRenderTarget(this.#target, this.#face);
    renderer.render(this.#mesh, this.#camera);
    renderer.setRenderTarget(before);
    this.#face = (this.#face + 1) % 6;
  }
}

const ASPHALT = new Color(0x6f6a62);
