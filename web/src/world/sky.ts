import type { GameContext } from '../contracts/game';
import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshLambertMaterial, PlaneGeometry, ShaderMaterial,
  SphereGeometry, Vector3,
} from 'three';
import type { WeatherState } from '../contracts/weather';
import { CLEAR_VISIBILITY } from '../contracts/weather';
import { daylightAt, smoothstep } from './daylight';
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
/** Closed cloud cover and dust by day. At night both turn into a dark version of themselves. */
const GREY = { top: new Color(0x8b959e), horizon: new Color(0xb4bcc2) };
const DUST = { top: new Color(0xa98352), horizon: new Color(0xc79f6b) };
const WHITE = new Color(0xffffff);
const FLASH = new Color(0xc8d6ff);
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
uniform float uClouds;
uniform float uDrift;
uniform vec3 uCloudLight;
varying vec3 vDirection;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(vec3(i, 1.0)), hash(vec3(i + vec2(1, 0), 1.0)), f.x),
    mix(hash(vec3(i + vec2(0, 1), 1.0)), hash(vec3(i + vec2(1, 1), 1.0)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDirection);
  // The lowest part is plain fog colour, so that distant buildings melt into it.
  vec3 color = mix(uHorizon, uTop, smoothstep(0.08, 0.65, d.y));
  float sun = max(dot(d, uSun), 0.0);
  float above = smoothstep(0.02, 0.12, d.y);
  float cover = 0.0;
  if (uClouds > 0.0 && d.y > 0.02) {
    // A flat layer of clouds seen from below.
    vec2 p = d.xz / (d.y + 0.12) * 1.6 + uDrift;
    float n = noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.27 + noise(p * 4.3 + 3.0) * 0.15 + noise(p * 8.9) * 0.08;
    float shape = smoothstep(0.78 - 0.75 * uClouds, 1.0 - 0.62 * uClouds, n);
    cover = mix(shape, 1.0, smoothstep(0.75, 1.0, uClouds)) * smoothstep(0.0, 0.12, uClouds);
    vec3 cloud = uCloudLight * (1.12 - 0.35 * n);
    color = mix(color, cloud, cover * 0.9 * smoothstep(0.05, 0.3, d.y));
  }
  float open = 1.0 - cover;
  color += uSunColor * open * (1.0 - uClouds * uClouds) * (pow(sun, 24.0) * 0.18 + smoothstep(0.9994, 0.9997, sun)) * above;
  vec3 cell = floor(d * 160.0);
  float star = step(0.9975, hash(cell)) * (1.0 - smoothstep(0.1, 0.45, length(fract(d * 160.0) - 0.5)));
  color += vec3(0.8, 0.85, 1.0) * star * open * (1.0 - uClouds * uClouds) * smoothstep(0.7, 1.0, uDarkness) * smoothstep(0.1, 0.4, d.y);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

export interface Sky {
  readonly darkness: number;
  /** Time and weather to light, haze and wet ground. */
  setConditions(hours: number, weather: WeatherState): void;
  /** Keeps the shadows around the player. */
  follow(x: number, z: number): void;
  dispose(): void;
}

/** Sky, sun or moon, ambient light, fog and the bare ground under the city. */
export function createSky({ scene, renderer, city }: GameContext, uniforms: WorldUniforms): Sky {
  const previousShadows = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = true;

  const fog = new Fog(0xffffff);
  scene.fog = fog;

  const skyUniforms = {
    uTop: { value: new Color() },
    uHorizon: { value: fog.color },
    uSun: { value: new Vector3(0, 1, 0) },
    uSunColor: { value: new Color() },
    uDarkness: { value: 0 },
    uClouds: { value: 0 },
    uDrift: { value: 0 },
    uCloudLight: { value: new Color() },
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
  const scratch = new Color();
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
    setConditions(hours, { clouds, rain, dust, visibility, wetness, lightning }) {
      const day = daylightAt(hours, city.center.lat);
      darkness = day.darkness;
      // Rain clouds are thicker, so less light comes through.
      const gloom = 1 - 0.4 * clouds * rain;
      const glow = day.glow * (1 - clouds) * (1 - dust);
      const nightly = 1 - 0.93 * darkness;
      const haze = 1 - smoothstep(100, CLEAR_VISIBILITY * 0.8, visibility);
      const blend = (out: Color, key: 'top' | 'horizon'): Color =>
        out
          .copy(DAY[key])
          .lerp(NIGHT[key], darkness)
          .lerp(DUSK[key], glow * 0.75)
          .lerp(scratch.copy(GREY[key]).multiplyScalar(nightly * gloom), smoothstep(0.1, 0.95, clouds) * 0.92)
          .lerp(scratch.copy(DUST[key]).multiplyScalar(nightly), dust * 0.9)
          .lerp(FLASH, lightning * 0.55);
      blend(skyUniforms.uTop.value, 'top');
      blend(fog.color, 'horizon');
      // Thick haze has no blue above it.
      skyUniforms.uTop.value.lerp(fog.color, haze);
      const reach = Math.min(visibility, CLEAR_VISIBILITY);
      fog.near = 0.3 * reach * (reach / CLEAR_VISIBILITY);
      fog.far = 0.97 * reach;

      uniforms.uSky.value.copy(fog.color).lerp(skyUniforms.uTop.value, 0.4);
      uniforms.uNight.value = darkness;
      uniforms.uWet.value = wetness;
      plain.material.color.set(DRY_GROUND).multiplyScalar(1 - 0.28 * wetness);
      skyUniforms.uDarkness.value = darkness;
      // Haze hides the shapes of clouds as well.
      skyUniforms.uClouds.value = clouds * (1 - haze);
      skyUniforms.uDrift.value = hours * 0.6;
      skyUniforms.uCloudLight.value
        .copy(GREY.horizon)
        .lerp(WHITE, 0.7 * (1 - clouds))
        .multiplyScalar(nightly * gloom)
        .lerp(DUSK.horizon, glow * 0.5)
        .lerp(fog.color, dust)
        .lerp(FLASH, lightning * 0.7);
      skyUniforms.uSun.value.set(day.x, day.y, day.z);
      skyUniforms.uSunColor.value.copy(DAY.light).lerp(DUSK.light, day.glow).multiplyScalar((1 - haze) * (1 - dust));

      // One light for both: the moon stands opposite the sun and takes over when both are faint.
      const isSun = day.y > -0.02;
      direction.set(day.x, day.y, day.z).multiplyScalar(isSun ? 1 : -1);
      direction.y = Math.max(direction.y, MIN_LIGHT_Y);
      direction.normalize();
      const height = Math.min(1, Math.abs(day.y + 0.02) / 0.25);
      const direct = (1 - smoothstep(0.2, 1, clouds)) * (1 - 0.75 * dust) * (1 - 0.8 * haze);
      light.intensity = (isSun ? 2.7 : 0.45) * height * direct;
      light.color.copy(isSun ? DAY.light : NIGHT.light);
      if (isSun) light.color.lerp(DUSK.light, day.glow);
      ambient.color.copy(skyUniforms.uTop.value).lerp(fog.color, 0.6);
      ambient.groundColor.set(DRY_GROUND).lerp(ambient.color, 0.35).multiplyScalar(0.7 - 0.45 * darkness);
      // What the clouds take from the sun comes back from the whole sky, but not all of it.
      ambient.intensity = 1.9 + 1.4 * darkness + 0.9 * (1 - direct) * (1 - darkness) * gloom + 3 * lightning;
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
