import type { GameContext } from '../contracts/game';
import {
  ACESFilmicToneMapping, BackSide, Color, Fog, HemisphereLight, LinearSRGBColorSpace, Float32BufferAttribute, Mesh, PlaneGeometry, ShaderMaterial,
  SphereGeometry, Vector3,
} from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import type { WeatherState } from '../contracts/weather';
import { CLEAR_VISIBILITY } from '../contracts/weather';
import { Ground } from './build/ground';
import { daylightAt, smoothstep } from './daylight';
import type { WorldMaterials } from './materials';
import { RenderOrder } from './materials';
import type { Surroundings } from './reflections';
import { RealSky } from './realSky';
import { CitySunShadow, smoothShadowEdges } from './sunShadow';

const EXPOSURE = 1.12;
/** The light never comes in flatter than this, or shadows would be endless. */
const MIN_LIGHT_Y = 0.16;

const DAY = { top: new Color(0x3f7fc4), horizon: new Color(0xcddade), light: new Color(0xffdfb6) };
const DUSK = { top: new Color(0x3d4f86), horizon: new Color(0xe39a68), light: new Color(0xff8a3c) };
const NIGHT = { top: new Color(0x0b1730), horizon: new Color(0x2c3d60), light: new Color(0xa9bce6) };
/** What a clear night sky sheds on the streets. Brighter and less blue than the sky looks, as if the city lit it. */
const NIGHT_AMBIENT = new Color(0x53617f);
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
/** `paintedSky` gives the final colour. */
const PAINTED_SKY = /* glsl */ `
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
vec3 paintedSky(vec3 d) {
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
  return color;
}`;
const SKY_FRAGMENT = /* glsl */ `
${PAINTED_SKY}
void main() {
  gl_FragColor = vec4(paintedSky(normalize(vDirection)), 1.0);
  #include <colorspace_fragment>
}`;

export interface Sky {
  readonly darkness: number;
  /** The sky of the Ultra level while it is in use. */
  readonly real: RealSky | null;
  /** What shiny things mirror. */
  readonly surroundings: Surroundings;
  /** Time and weather to light, haze and wet ground. */
  setConditions(hours: number, weather: WeatherState): void;
  /** Goes over to the sky of the Ultra level or back. Call `setConditions` afterwards. */
  setRealistic(realistic: boolean): void;
  /** Texels on each side of a map, and the radius of the wide one. */
  setShadows(mapSize: number, radius: number): void;
  dispose(): void;
}

/** What the ground shader reads from every vertex: a colour, and that it is soil. */
function plainGeometry(width: number, depth: number): PlaneGeometry {
  const geometry = new PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
  const { r, g, b } = new Color().setHex(DRY_GROUND, LinearSRGBColorSpace);
  geometry.setAttribute('color', new Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [r, g, b, 1]), 4));
  geometry.setAttribute('detail', new Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [0, 0, 0, Ground.Soil]), 4));
  return geometry;
}

/** Sky, sun or moon, ambient light, fog and the bare ground under the city. */
export function createSky({ scene, renderer, city }: GameContext, materials: WorldMaterials): Sky {
  const { uniforms } = materials;
  const before = { shadows: renderer.shadowMap.enabled, toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure };
  renderer.shadowMap.enabled = true;
  smoothShadowEdges();
  // For everything lit. Sky and fog are painted in their final colours and match each other.
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;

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
  const painted = new ShaderMaterial({
    uniforms: skyUniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT,
    side: BackSide, depthTest: false, depthWrite: false, fog: false,
  });
  const dome = new Mesh(new SphereGeometry(100, 24, 12), painted);
  dome.frustumCulled = false;
  dome.renderOrder = RenderOrder.Sky;

  // The only flat thing that writes depth: it closes the city from below for everything that stands on it.
  const { minX, minZ, maxX, maxZ } = city.bounds;
  const plain = new Mesh(
    plainGeometry(maxX - minX + 6000, maxZ - minZ + 6000),
    materials.plain,
  );
  plain.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  plain.renderOrder = RenderOrder.Plain;
  plain.receiveShadow = true;

  const ambient = new HemisphereLight();
  const light = new SunLight();
  light.castShadow = true;
  light.shadow.dispose();
  const shadow = new CitySunShadow();
  light.shadow = shadow;
  scene.add(dome, plain, ambient, light);

  const scratch = new Color();
  let darkness = 0;
  let real: RealSky | null = null, realistic = false;

  const surroundings: Surroundings = {
    top: skyUniforms.uTop.value,
    horizon: fog.color,
    sun: skyUniforms.uSun.value,
    sunColor: new Color(),
    get darkness() {
      return darkness;
    },
  };

  return {
    surroundings,
    get real() {
      return realistic ? real : null;
    },
    get darkness() {
      return darkness;
    },
    setConditions(hours, { clouds, rain, dust, visibility, wetness, lightning }) {
      const day = daylightAt(hours, city.center.lat);
      darkness = day.darkness;
      // Rain clouds are thicker, so less light comes through.
      const gloom = 1 - 0.4 * clouds * rain;
      const glow = day.glow * (1 - clouds) * (1 - dust);
      const nightly = 1 - 0.88 * darkness;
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
      uniforms.uHours.value = hours;
      uniforms.uWet.value = wetness;
      uniforms.uRain.value = rain;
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
      // The light shines from its position towards the origin.
      light.position.set(day.x, day.y, day.z).multiplyScalar(isSun ? 1 : -1);
      light.position.y = Math.max(light.position.y, MIN_LIGHT_Y);
      light.position.normalize();
      uniforms.uSun.value.copy(light.position);
      const height = Math.min(1, Math.abs(day.y + 0.02) / 0.25);
      const direct = (1 - smoothstep(0.2, 1, clouds)) * (1 - 0.75 * dust) * (1 - 0.8 * haze);
      light.intensity = (isSun ? 3.8 : 2) * height * direct;
      light.color.copy(isSun ? DAY.light : NIGHT.light);
      if (isSun) light.color.lerp(DUSK.light, day.glow);
      surroundings.sunColor.copy(light.color).multiplyScalar(isSun ? height * direct : 0);
      ambient.color.copy(skyUniforms.uTop.value).lerp(fog.color, 0.75).lerp(NIGHT_AMBIENT, 0.75 * darkness);
      ambient.groundColor.set(DRY_GROUND).lerp(ambient.color, 0.35).multiplyScalar(0.7 - 0.25 * darkness);
      // What the clouds take from the sun comes back from the whole sky, but not all of it.
      ambient.intensity = 2.1 + 3.8 * darkness + 1.1 * day.glow * (1 - darkness) + 0.9 * (1 - direct) * (1 - darkness) * gloom + 3 * lightning;
      if (!realistic || !real) return;
      real.apply(
        { sun: day, horizon: fog.color, glow: day.glow, darkness, clouds, dust, haze, direct, fogNear: fog.near, fogFar: fog.far, exposure: EXPOSURE },
        light, ambient,
      );
      // The haze comes after the scene.
      fog.near = 1e6;
      fog.far = 2e6;
    },
    setRealistic(next) {
      if (next === realistic) return;
      realistic = next;
      if (next) (real ??= new RealSky(scene, SKY_VERTEX, { functions: PAINTED_SKY, uniforms: skyUniforms })).show();
      else real?.hide();
      dome.material = next && real ? real.material : painted;
    },
    setShadows: (mapSize, radius) => shadow.resize(mapSize, radius),
    dispose() {
      scene.remove(dome, plain, ambient, light);
      if (scene.fog === fog) scene.fog = null;
      light.dispose();
      ambient.dispose();
      dome.geometry.dispose();
      painted.dispose();
      real?.dispose();
      plain.geometry.dispose();
      renderer.shadowMap.enabled = before.shadows;
      renderer.toneMapping = before.toneMapping;
      renderer.toneMappingExposure = before.exposure;
    },
  };
}
