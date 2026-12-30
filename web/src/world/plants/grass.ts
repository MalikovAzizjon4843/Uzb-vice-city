import type { Camera, WebGLRenderer } from 'three';
import {
  BufferAttribute, Color, DoubleSide, InstancedBufferGeometry, LinearFilter, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget,
} from 'three';
import { DITCH, Ground, PAVEMENT_WIDTH } from '../build/ground';
import { COMMON, GRASS_LAYER } from '../materials';
import type { PlantUniforms } from './materials';
import { litMaterial } from './materials';

/** Tufts on each side of the square that lies ahead of the camera, and metres between them. */
const SIDE = 172;
const SPACING = 0.225;
/** Tufts become shorter from here on and are gone at the end. */
const FADE = [17, 33] as const;
/** The map of where grass grows: metres and pixels on each side, and how far the camera may go before it is drawn anew. */
const MAP_SPAN = 96;
const MAP_SIZE = 1024;
const MAP_STEP = 10;

/** The ground seen from above. Colour of the grass in rgb, its height in alpha, 0.3 m at most. Follows GROUND in world/materials.ts. */
const MAP_FRAGMENT = /* glsl */ `
varying vec4 vDetail;
varying vec3 vBase;
varying vec3 vWorld;
${COMMON}
void main() {
  int kind = int(vDetail.w + 0.5);
  float height = 0.0;
  vec3 color = vBase;
  if (kind == ${Ground.Grass} || kind == ${Ground.Verge} || kind == ${Ground.VergeWithDitch}) {
    vec2 at = vWorld.xz;
    float wide = noise(at * 0.045), middle = noise(at * 0.35);
    float worn = smoothstep(0.62, 0.9, noise(at * 0.13 + 7.0) * 0.75 + noise(at * 0.9) * 0.35 - 0.1);
    float edge = vDetail.x, d = abs(vDetail.x) - vDetail.z;
    height = 0.07 + 0.05 * wide;
    if (kind != ${Ground.Grass}) {
      worn = max(worn, smoothstep(0.45, 0.7, noise(at * 0.08 + 3.0) + 0.25 * middle - 0.1));
      edge = smoothstep(3.6, 5.6, d);
      height = 0.10 + 0.13 * middle;
      if (d < ${(PAVEMENT_WIDTH + 0.08).toFixed(2)}) height = 0.0;
      if (kind == ${Ground.VergeWithDitch} && d < ${(DITCH.to + 0.12).toFixed(2)}) height = 0.0;
    }
    color *= mix(mix(vec3(1.25, 1.08, 0.75), vec3(0.78, 0.92, 0.80), wide), vec3(1.0), 0.35) * (0.82 + 0.36 * middle);
    color = mix(color, vec3(0.40, 0.33, 0.23) * (0.8 + 0.4 * middle), worn);
    height *= (1.0 - smoothstep(0.25, 0.75, worn)) * (1.0 - smoothstep(0.25, 0.8, edge));
  }
  gl_FragColor = vec4(sqrt(color), height / 0.3);
}`;

/** A field of tufts that goes with the camera. Each one always stands in the same place and finds its height on the map. */
export class Grass {
  readonly #scene: Scene;
  readonly #ground = new Scene();
  readonly #renderer: WebGLRenderer;
  readonly #mesh: Mesh<InstancedBufferGeometry>;
  readonly #map: WebGLRenderTarget;
  readonly #mapMaterial: ShaderMaterial;
  readonly #above = new OrthographicCamera(-MAP_SPAN / 2, MAP_SPAN / 2, MAP_SPAN / 2, -MAP_SPAN / 2, 1, 100);
  readonly #middle = { value: new Vector2(1e9, 1e9) };
  readonly #first = { value: new Vector2() };
  readonly #forward = new Vector3();
  readonly #clear = new Color();
  #stale = true;

  constructor(scene: Scene, renderer: WebGLRenderer, uniforms: PlantUniforms) {
    this.#scene = scene;
    this.#renderer = renderer;
    this.#map = new WebGLRenderTarget(MAP_SIZE, MAP_SIZE, { depthBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter });
    this.#mapMaterial = new ShaderMaterial({
      side: DoubleSide, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false,
      uniforms: { uNight: uniforms['uNight']!, uSky: uniforms['uSky']!, uWet: uniforms['uWet']! },
      vertexShader: /* glsl */ `
attribute vec4 detail;
attribute vec4 color;
varying vec4 vDetail;
varying vec3 vBase;
varying vec3 vWorld;
void main() {
  vDetail = detail;
  vBase = pow(color.rgb, vec3(2.2));
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`,
      fragmentShader: MAP_FRAGMENT,
    });
    this.#above.rotation.set(-Math.PI / 2, 0, 0);

    this.#mesh = new Mesh(tuft(), litMaterial({
      key: 'grass',
      uniforms: { ...uniforms, uMap: { value: this.#map.texture }, uMiddle: this.#middle, uFirst: this.#first },
      vertexHead: /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uMiddle;
uniform vec2 uFirst;
uniform vec3 uEye;
uniform vec2 uWind;
uniform float uTime;
varying vec3 vWorld;
varying vec4 vGrass;
varying float vKeep;
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`,
      vertex: /* glsl */ `
vec2 cell = uFirst + vec2(gl_InstanceID % ${SIDE}, gl_InstanceID / ${SIDE});
vec2 pick = mod(cell, 4096.0);
float a = hash2(pick), b = hash2(pick + 71.0), c = hash2(pick + 153.0);
vec2 root = (cell + vec2(a, b)) * ${SPACING.toFixed(2)};
vec4 ground = textureLod(uMap, vec2(root.x - uMiddle.x, uMiddle.y - root.y) / ${MAP_SPAN.toFixed(1)} + 0.5, 0.0);
float away = distance(root, uEye.xz);
float tall = ground.a * 0.3 * (0.55 + 0.9 * c) * (1.0 - smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, away + 6.0 * b));
vKeep = tall > 0.012 ? 1.0 : 0.0;
float sa = sin(a * 40.0), ca = cos(a * 40.0), h = position.y;
vec2 flatPlace = vec2(position.x * ca - position.z * sa, position.x * sa + position.z * ca) * (0.6 + 4.0 * tall);
vec2 blow = uWind * (0.4 + 0.6 * sin(uTime * 1.7 + dot(root, vec2(0.55, 0.35)))) * tall * 0.5 * h * h;
vWorld = vec3(root.x + flatPlace.x + blow.x, tall * h, root.y + flatPlace.y + blow.y);
transformed = vWorld;
// The colour of the ground at the foot, a little lighter at the tip. The factors make up for the occlusion among the blades, measured against bare lawn.
vGrass = vec4(ground.rgb * ground.rgb * vec3(1.4, 1.36, 1.68) * mix(1.0, 1.22, h * h) * (0.95 + 0.1 * c), h);
vNormal = normalize((viewMatrix * vec4(flatPlace.x * 0.6, 1.0, flatPlace.y * 0.6, 0.0)).xyz);`,
      fragmentHead: 'varying vec4 vGrass;',
      fragment: 'diffuseColor.rgb = vGrass.rgb * (1.0 - 0.28 * uWet);\ngLeaf = 0.2 * vGrass.a;\ngSky = 1.0;\ngDull = 0.0;',
      normal: 'normal = normalize(vNormal);',
    }, false));
    this.#mesh.frustumCulled = false;
    this.#mesh.receiveShadow = true;
    this.#mesh.matrixAutoUpdate = false;
    scene.add(this.#mesh);
  }

  groundChanged(): void {
    this.#stale = true;
  }

  set visible(visible: boolean) {
    this.#mesh.visible = visible;
  }

  update(camera: Camera): void {
    const eye = camera.matrixWorld.elements;
    const x = eye[12]!, z = eye[14]!;
    camera.getWorldDirection(this.#forward).setY(0).normalize();
    // Little of the square lies behind the camera.
    const ahead = (SIDE * SPACING) / 2 - 5;
    const half = SIDE / 2;
    this.#first.value.set(Math.floor((x + this.#forward.x * ahead) / SPACING - half), Math.floor((z + this.#forward.z * ahead) / SPACING - half));
    if (this.#stale || Math.hypot(x - this.#middle.value.x, z - this.#middle.value.y) > MAP_STEP) this.#drawMap(x, z);
  }

  dispose(): void {
    this.#mesh.removeFromParent();
    this.#mesh.geometry.dispose();
    (this.#mesh.material as { dispose(): void }).dispose();
    this.#mapMaterial.dispose();
    this.#map.dispose();
  }

  #drawMap(x: number, z: number): void {
    if (this.#stale) this.#collect();
    this.#stale = false;
    this.#middle.value.set(x, z);
    this.#above.position.set(x, 50, z);
    this.#above.updateMatrixWorld();
    const renderer = this.#renderer;
    const target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.#clear);
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(this.#map);
    renderer.render(this.#ground, this.#above);
    renderer.setRenderTarget(target);
    renderer.setClearColor(this.#clear, alpha);
  }

  /** The real scene cannot be drawn for the map: without its lights three.js would check every material again, for 80 ms. */
  #collect(): void {
    this.#ground.clear();
    this.#scene.traverse((o) => {
      if (!(o instanceof Mesh) || !o.layers.isEnabled(GRASS_LAYER)) return;
      const copy = new Mesh(o.geometry, this.#mapMaterial);
      copy.matrixAutoUpdate = copy.matrixWorldAutoUpdate = false;
      copy.matrixWorld.copy(o.matrixWorld);
      copy.renderOrder = o.renderOrder;
      this.#ground.add(copy);
    });
  }
}

/** Six bent blades. */
function tuft(): InstancedBufferGeometry {
  const position: number[] = [], index: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4, r = 0.03 + 0.012 * i, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const wx = -Math.sin(a + 0.6) * 0.0082, wz = Math.cos(a + 0.6) * 0.0082, lean = 0.05 + 0.008 * i, tall = 0.7 + 0.3 * ((i * 0.37) % 1);
    const first = position.length / 3;
    position.push(x - wx, 0, z - wz, x + wx, 0, z + wz);
    position.push(x - wx * 0.8 + Math.cos(a) * lean * 0.35, tall * 0.55, z - wz * 0.8 + Math.sin(a) * lean * 0.35);
    position.push(x + wx * 0.8 + Math.cos(a) * lean * 0.35, tall * 0.55, z + wz * 0.8 + Math.sin(a) * lean * 0.35);
    position.push(x + Math.cos(a) * lean, tall, z + Math.sin(a) * lean);
    index.push(first, first + 1, first + 3, first, first + 3, first + 2, first + 2, first + 3, first + 4);
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(position.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  g.instanceCount = SIDE * SIDE;
  return g;
}
