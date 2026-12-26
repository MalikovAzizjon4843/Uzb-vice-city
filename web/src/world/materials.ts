import type { IUniform, Material } from 'three';
import { Color, MeshLambertMaterial, Vector3 } from 'three';

/** Values shared by all world shaders, changed in place by the sky. */
export interface WorldUniforms {
  /** 0 by day, 1 at night. */
  readonly uNight: IUniform<number>;
  /** Colour that water and glass reflect. */
  readonly uSky: IUniform<Color>;
  /** Water on the ground, 0..1. */
  readonly uWet: IUniform<number>;
}

export interface WorldMaterials {
  readonly building: Material;
  readonly ground: Material;
  readonly asphalt: Material;
  readonly prop: Material;
  readonly uniforms: WorldUniforms;
  dispose(): void;
}

/** Drawing order of the flat layers. Everything else has 0 and is drawn later. */
export const RenderOrder = { Sky: -10, Plain: -9, Ground: -8, Asphalt: -7, Contact: -4 } as const;

const COMMON = /* glsl */ `
uniform float uNight;
uniform vec3 uSky;
uniform float uWet;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// How much of a pixel of width w lies between lo and hi, for p that repeats every 1.
float band(float p, float lo, float hi, float w) {
  float c = clamp((p - lo) / w + 0.5, 0.0, 1.0) * clamp((hi - p) / w + 0.5, 0.0, 1.0);
  return mix(c, hi - lo, smoothstep(0.4, 1.0, w));
}
// The same for one line of the given half width around 0.
float line(float d, float halfWidth, float w) {
  return clamp((halfWidth - abs(d)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * halfWidth / w);
}
`;

/** Windows. vDetail: column, floor, facade style, seed. */
const FACADE = /* glsl */ `
vec2 size = fwidth(vDetail.xy);
float style = floor(vDetail.z + 0.5);
// Interpolation leaves tiny errors that the hash would blow up into noise.
float seed = floor(vDetail.w + 0.5);
if (style > 0.5) {
  vec4 r = style < 1.5 ? vec4(0.24, 0.30, 0.76, 0.80) : style < 2.5 ? vec4(0.05, 0.18, 0.95, 0.93) : vec4(0.08, 0.62, 0.92, 0.84);
  vec2 f = fract(vDetail.xy);
  float glass = band(f.x, r.x, r.z, size.x) * band(f.y, r.y, r.w, size.y);
  float pick = hash(floor(vDetail.xy) + seed * 7.0);
  vec3 pane = mix(vec3(0.035, 0.05, 0.065), uSky, 0.18 + 0.12 * pick);
  diffuseColor.rgb = mix(diffuseColor.rgb, pane, glass);
  float lit = mix(step(0.66, pick), 0.34, smoothstep(0.5, 1.2, max(size.x, size.y)));
  vec3 warm = mix(vec3(1.0, 0.62, 0.28), vec3(0.95, 0.85, 0.68), hash(floor(vDetail.yx) + seed));
  totalEmissiveRadiance += warm * (lit * glass * uNight * 0.85);
}
// Less of the sky reaches the foot of a wall.
diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(-0.4, 2.4, vWorld.y));
`;

/** Water has alpha 0. */
const GROUND = /* glsl */ `
float water = 1.0 - vColor.a;
float grain = noise(vWorld.xz * 0.35) * 0.6 + noise(vWorld.xz * 0.045) * 0.7;
diffuseColor.rgb *= mix(0.80 + 0.30 * grain, 1.0, water);
float grazing = pow(1.0 - clamp(normalize(cameraPosition - vWorld).y, 0.0, 1.0), 4.0);
totalEmissiveRadiance += uSky * (water * (0.08 + 0.6 * grazing));
diffuseColor.rgb *= (1.0 - 0.6 * water * grazing) * (1.0 - 0.28 * uWet * (1.0 - water));
`;

/** Lane markings. vDetail: metres to the right of the centre, metres along, half width, code (build/ground.ts). */
const ASPHALT = /* glsl */ `
diffuseColor.rgb *= 0.88 + 0.16 * noise(vWorld.xz * 0.6) + 0.10 * noise(vWorld.xz * 0.06);
vec2 size = max(fwidth(vDetail.xy), 1e-4);
float code = floor(vDetail.w + 0.5);
float style = floor(code / 16.0);
if (style > 0.5) {
  float across = vDetail.x;
  float lanes = max(code - style * 16.0, 1.0);
  float lane = 2.0 * vDetail.z / lanes;
  float dash = band(fract(vDetail.y / 9.0), 0.0, 0.34, size.y / 9.0);
  float near = floor((across + vDetail.z) / lane + 0.5);
  float separator = near > 0.5 && near < lanes - 0.5 ? line(across + vDetail.z - near * lane, 0.07, size.x) : 0.0;
  float edge = line(abs(across) - vDetail.z + 0.25, 0.07, size.x);
  float paint = 0.0;
  vec3 paintColor = vec3(0.72, 0.72, 0.69);
  if (style < 1.5) {
    float centre = across - (floor(lanes / 2.0) * lane - vDetail.z);
    float solid = lanes > 3.5 ? line(abs(centre) - 0.16, 0.07, size.x) : line(centre, 0.07, size.x);
    paint = max(edge, abs(centre) < lane * 0.5 ? solid : separator * dash);
  } else if (style < 2.5) {
    paint = max(edge, separator * dash);
  } else if (style < 3.5) {
    paint = line(across, 0.06, size.x) * dash;
  } else if (style < 5.5) {
    if (style < 4.5) {
      float sleeper = band(fract(vDetail.y / 0.65), 0.0, 0.4, size.y / 0.65) * line(across, 1.3, size.x);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.10, 0.085), sleeper * 0.7);
    }
    paintColor = vec3(0.30, 0.31, 0.33);
    paint = line(abs(across) - 0.76, 0.05, size.x);
  } else {
    paint = band(fract(across), 0.25, 0.75, size.x);
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, paintColor, paint * 0.85);
}
if (uWet > 0.0) {
  // A film of water everywhere and puddles in the low places. They reflect the sky colour, not the scene.
  float hollow = noise(vWorld.xz * 0.11) * 0.65 + noise(vWorld.xz * 0.43) * 0.35;
  float puddle = smoothstep(0.76 - 0.26 * uWet, 0.92 - 0.26 * uWet, hollow) * smoothstep(0.1, 0.5, uWet);
  float fresnel = 0.04 + 0.7 * pow(1.0 - clamp(normalize(cameraPosition - vWorld).y, 0.0, 1.0), 4.0);
  float mirror = fresnel * mix(0.35 * uWet, 1.0, puddle);
  diffuseColor.rgb *= (1.0 - 0.45 * uWet) * (1.0 - 0.35 * puddle) * (1.0 - mirror);
  totalEmissiveRadiance += uSky * mirror;
}
`;

/** Alpha 0 marks parts that shine at night. */
const PROP = /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * ((1.0 - vColor.a) * uNight * 1.6);
`;

function lambert(uniforms: WorldUniforms, key: string, fragment: string, detail: boolean): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const varyings = `varying vec3 vWorld;\n${detail ? 'varying vec4 vDetail;\n' : ''}`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${varyings}${detail ? 'attribute vec4 detail;' : ''}`)
      // Colours are stored as sRGB, where eight bits are enough for dark ones too.
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2));')
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n${detail ? 'vDetail = detail;' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${varyings}${COMMON}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${fragment}`);
  };
  material.customProgramCacheKey = () => `world-${key}`;
  return material;
}

export function createMaterials(): WorldMaterials {
  const uniforms: WorldUniforms = { uNight: { value: 0 }, uSky: { value: new Color() }, uWet: { value: 0 } };
  const building = lambert(uniforms, 'building', FACADE, true);
  const ground = lambert(uniforms, 'ground', GROUND, false);
  const asphalt = lambert(uniforms, 'asphalt', ASPHALT, true);
  const prop = lambert(uniforms, 'prop', PROP, false);
  // The flat layers share one plane. They are painted one over another before anything that stands on
  // them, which needs no depth and cannot flicker at a distance.
  for (const m of [ground, asphalt]) {
    m.depthTest = false;
    m.depthWrite = false;
  }
  const all = [building, ground, asphalt, prop];
  return { building, ground, asphalt, prop, uniforms, dispose: () => all.forEach((m) => m.dispose()) };
}

export const UP = new Vector3(0, 1, 0);
