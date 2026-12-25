import type { GameContext } from '../contracts/game';
import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshLambertMaterial, PlaneGeometry, ShaderMaterial,
  SphereGeometry, Vector3,
} from 'three';
import { LOAD_DISTANCE } from './blockStreamer';
import { daylightAt } from './daylight';
import type { WorldUniforms } from './materials';
import { RenderOrder } from './materials';

const SHADOW_HALF = 110;
const SHADOW_MAP = 2048;
const SUN_DISTANCE = 400;
/** The light never comes in flatter than this, or shadows would be endless. */
const MIN_LIGHT_Y = 0.16;

const DAY = { top: new Color(0x3f7fc4), horizon: new Color(0xc3d8e6), light: new Color(0xfff2dd) };
const DUSK = { top: new Color(0x3d4f86), horizon: new Color(0xe39a68), light: new Color(0xff9a52) };
const NIGHT = { top: new Color(0x060b18), horizon: new Color(0x18223a), light: new Color(0x8ea6d8) };
const DRY_GROUND = 0xa59a80;

const SKY_VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
}`;
const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uDarkness;
varying vec3 vDirection;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
  vec3 d = normalize(vDirection);
  // The lowest part is plain fog colour, so that distant buildings melt into it.
  vec3 color = mix(uHorizon, uTop, smoothstep(0.08, 0.65, d.y));
  float sun = max(dot(d, uSun), 0.0);
  float above = smoothstep(0.02, 0.12, d.y);
  color += uSunColor * (pow(sun, 24.0) * 0.18 + smoothstep(0.9994, 0.9997, sun)) * above;
  vec3 cell = floor(d * 160.0);
  float star = step(0.9975, hash(cell)) * (1.0 - smoothstep(0.1, 0.45, length(fract(d * 160.0) - 0.5)));
  color += vec3(0.8, 0.85, 1.0) * star * smoothstep(0.7, 1.0, uDarkness) * smoothstep(0.1, 0.4, d.y);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

export interface Sky {
  readonly darkness: number;
  setTime(hours: number): void;
  /** Keeps the shadows around the player. */
  follow(x: number, z: number): void;
  dispose(): void;
}

/** Sky, sun or moon, ambient light, fog and the bare ground under the city. */
export function createSky({ scene, renderer, city }: GameContext, uniforms: WorldUniforms): Sky {
  const previousShadows = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = true;

  const fog = new Fog(0xffffff, LOAD_DISTANCE * 0.3, LOAD_DISTANCE * 0.97);
  scene.fog = fog;

  const skyUniforms = {
    uTop: { value: new Color() },
    uHorizon: { value: fog.color },
    uSun: { value: new Vector3(0, 1, 0) },
    uSunColor: { value: new Color() },
    uDarkness: { value: 0 },
  };
  const dome = new Mesh(
    new SphereGeometry(100, 24, 12),
    new ShaderMaterial({
      uniforms: skyUniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT,
      side: BackSide, depthTest: false, depthWrite: false, fog: false,
    }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = RenderOrder.Sky;

  // The only flat thing that writes depth: it closes the city from below for everything that stands on it.
  const { minX, minZ, maxX, maxZ } = city.bounds;
  const plain = new Mesh(
    new PlaneGeometry(maxX - minX + 6000, maxZ - minZ + 6000).rotateX(-Math.PI / 2),
    new MeshLambertMaterial({ color: DRY_GROUND }),
  );
  plain.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  plain.renderOrder = RenderOrder.Plain;
  plain.receiveShadow = true;

  const ambient = new HemisphereLight();
  const light = new DirectionalLight();
  light.castShadow = true;
  light.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.12;
  Object.assign(light.shadow.camera, {
    left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: SUN_DISTANCE * 2,
  });
  light.shadow.camera.updateProjectionMatrix();
  scene.add(dome, plain, ambient, light, light.target);

  const direction = new Vector3(0, 1, 0);
  const focus = new Vector3();
  let darkness = 0;

  const place = (): void => {
    // Move in whole texels, or the edges of shadows would crawl while driving.
    const texel = (SHADOW_HALF * 2) / SHADOW_MAP;
    const right = new Vector3(0, 1, 0).cross(direction).normalize();
    const up = direction.clone().cross(right);
    const a = Math.round(focus.dot(right) / texel) * texel - focus.dot(right);
    const b = Math.round(focus.dot(up) / texel) * texel - focus.dot(up);
    light.target.position.copy(focus).addScaledVector(right, a).addScaledVector(up, b);
    light.position.copy(light.target.position).addScaledVector(direction, SUN_DISTANCE);
    light.target.updateMatrixWorld();
  };

  return {
    get darkness() {
      return darkness;
    },
    setTime(hours) {
      const day = daylightAt(hours, city.center.lat);
      darkness = day.darkness;
      const blend = (out: Color, key: 'top' | 'horizon' | 'light'): Color =>
        out.copy(DAY[key]).lerp(NIGHT[key], darkness).lerp(DUSK[key], day.glow * 0.75);
      blend(skyUniforms.uTop.value, 'top');
      blend(fog.color, 'horizon');
      uniforms.uSky.value.copy(fog.color).lerp(skyUniforms.uTop.value, 0.4);
      uniforms.uNight.value = darkness;
      skyUniforms.uDarkness.value = darkness;
      skyUniforms.uSun.value.set(day.x, day.y, day.z);
      skyUniforms.uSunColor.value.copy(DAY.light).lerp(DUSK.light, day.glow);

      // One light for both: the moon stands opposite the sun and takes over when both are faint.
      const isSun = day.y > -0.02;
      direction.set(day.x, day.y, day.z).multiplyScalar(isSun ? 1 : -1);
      direction.y = Math.max(direction.y, MIN_LIGHT_Y);
      direction.normalize();
      const height = Math.min(1, Math.abs(day.y + 0.02) / 0.25);
      light.intensity = (isSun ? 2.7 : 0.45) * height;
      light.color.copy(isSun ? DAY.light : NIGHT.light);
      if (isSun) light.color.lerp(DUSK.light, day.glow);
      ambient.color.copy(skyUniforms.uTop.value).lerp(fog.color, 0.6);
      ambient.groundColor.set(DRY_GROUND).lerp(ambient.color, 0.35).multiplyScalar(0.7 - 0.45 * darkness);
      ambient.intensity = 1.9 + 1.4 * darkness;
      place();
    },
    follow(x, z) {
      focus.set(x, 0, z);
      place();
    },
    dispose() {
      scene.remove(dome, plain, ambient, light, light.target);
      if (scene.fog === fog) scene.fog = null;
      light.dispose();
      ambient.dispose();
      for (const m of [dome, plain]) {
        m.geometry.dispose();
        m.material.dispose();
      }
      renderer.shadowMap.enabled = previousShadows;
    },
  };
}
