import type { IUniform, Material } from 'three';
import {
  Color, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshLambertMaterial, RGBAIntegerFormat, RepeatWrapping,
  UnsignedByteType, Vector3,
} from 'three';
import { ACCENTS, FRAMES, LAYOUT_COUNT, PERIOD, Tile, layoutTable } from './build/facades';
import { LAYERS, SIGN_COUNT, TILE_SIZE, WALL_GAIN, paintAtlas } from './facadeAtlas';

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

/**
 * Walls. vDetail: bays, floors. vWall: code of the wall and of the look (build/facades.ts), 0 for all that is not a wall.
 * Which tile stands in a bay comes from uLayout, how it is painted from uAtlas (facadeAtlas.ts).
 */
const FACADE = /* glsl */ `
float code = floor(vWall.x + 0.5) - 1.0;
float look = floor(vWall.y + 0.5);
float seed = mod(look, 256.0);
vec2 cell = max(floor(vDetail - 1e-4), 0.0);
float levels = floor(code / 1024.0);
int row = cell.y < 0.5 ? 0 : cell.y > levels - 1.5 ? 2 : 1;
int column = (int(cell.x) + int(mod(floor(max(code, 0.0) / 128.0), 8.0))) & ${PERIOD - 1};
uvec4 bay = texelFetch(uLayout, ivec2(column, int(mod(max(code, 0.0), 128.0)) * 3 + row), 0);
float pick = hash(cell + seed * 7.0);
uint tile = hash(cell.yx + seed * 3.0) < 0.27 ? bay.g : bay.r;
vec2 dx = dFdx(vDetail), dy = dFdy(vDetail);
// Shares of wall, glass, frame and accent.
vec4 part = textureGrad(uAtlas, vec3(vDetail, float(tile)), dx, dy);
if (code > -0.5) {
  vec2 f = fract(vDetail);
  bool isShop = tile >= ${Tile.ShopWide}u && tile <= ${Tile.ShopDoor}u;
  bool isSign = isShop && f.y > 0.79 && f.y < 0.95;
  if (isSign) {
    float word = floor(hash(cell + seed * 5.0) * ${SIGN_COUNT}.0);
    vec2 scale = vec2(1.0, ${(1 / SIGN_COUNT).toFixed(4)} / 0.16);
    vec2 at = vec2(f.x, (word + (f.y - 0.79) / 0.16) * ${(1 / SIGN_COUNT).toFixed(4)});
    part = textureGrad(uAtlas, vec3(at, ${Tile.Signs}.0), dx * scale, dy * scale);
  }
  float age = floor(look / 16384.0);
  // Rain leaves streaks under everything that sticks out, and dust gathers in patches.
  float streaks = noise(vec2(vDetail.x * 9.0 + seed, vWorld.y * 0.35)) * 0.6 + noise(vec2(vDetail.x * 1.3 + seed, vWorld.y * 0.5)) * 0.6;
  vec3 dirt = mix(vec3(1.0), vec3(0.70, 0.66, 0.60), smoothstep(0.5, 1.0, streaks) * (0.12 + 0.26 * age));

  vec3 accent = uAccents[int(mod(floor(look / 256.0), 16.0))];
  vec3 frame = uFrames[int(mod(floor(look / 4096.0), 4.0))];
  float gloss = float(bay.a) / 255.0;
  vec3 eye = normalize(cameraPosition - vWorld);
  float grazing = pow(1.0 - clamp(abs(dot(eye, normalize(cross(dFdx(vWorld), dFdy(vWorld))))), 0.0, 1.0), 3.0);
  vec3 pane = mix(vec3(0.03, 0.045, 0.06), uSky, 0.16 + 0.12 * pick + 0.22 * gloss + (0.2 + 0.4 * gloss) * grazing);
  // Some have their curtains drawn.
  float curtain = step(0.72, fract(pick * 7.3)) * (1.0 - gloss) * (isShop || tile == ${Tile.LatticeStar}u || tile == ${Tile.LatticeRings}u ? 0.0 : 1.0);
  pane = mix(pane, vec3(0.42, 0.38, 0.32), curtain * 0.55);
  diffuseColor.rgb = (diffuseColor.rgb * (part.r * ${WALL_GAIN.toFixed(1)}) + accent * part.a) * dirt + frame * part.b + pane * part.g;
  // Next to lit windows the walls look darker.
  diffuseColor.rgb *= 1.0 - 0.35 * uNight;

  float lit = isSign ? 1.0 : step(1.0 - float(bay.b) / 255.0, pick);
  vec3 warm = mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.66, 0.30), fract(pick * 13.7));
  if (isShop) warm = vec3(1.0, 0.70, 0.36);
  // Lamps hang from the ceiling, so the lower part of a window is darker.
  float glow = (isShop ? 1.0 : 0.6 + 0.4 * fract(pick * 5.1)) * mix(0.6, 1.1, f.y);
  totalEmissiveRadiance += warm * (part.g * lit * glow * uNight);
  // Goods and frames in a lit shop window, and signs.
  if (isShop) totalEmissiveRadiance += (accent * part.a * 0.35 + frame * part.b * (isSign ? 0.8 : 0.3)) * uNight;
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

/** What a vertex carries to the fragment shader: names of varyings, filled from `detail`. */
const INPUTS = {
  none: { declare: '', attribute: '', fill: '' },
  detail: { declare: 'varying vec4 vDetail;', attribute: 'attribute vec4 detail;', fill: 'vDetail = detail;' },
  // Codes are the same on a whole wall. Interpolation would only add errors.
  wall: {
    declare: 'varying vec2 vDetail;\nflat varying vec2 vWall;', attribute: 'attribute vec4 detail;',
    fill: 'vDetail = detail.xy;\nvWall = detail.zw;',
  },
} as const;

const WALL_UNIFORMS = /* glsl */ `
uniform highp sampler2DArray uAtlas;
uniform highp usampler2D uLayout;
uniform vec3 uAccents[${ACCENTS.length}];
uniform vec3 uFrames[${FRAMES.length}];
`;

function lambert(uniforms: Record<string, IUniform>, key: string, fragment: string, input: keyof typeof INPUTS): MeshLambertMaterial {
  const { declare, attribute, fill } = INPUTS[input];
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const varyings = `varying vec3 vWorld;\n${declare}\n`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${varyings}${attribute}`)
      // Colours are stored as sRGB, where eight bits are enough for dark ones too.
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2));')
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n${fill}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${varyings}${COMMON}${input === 'wall' ? WALL_UNIFORMS : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${fragment}`);
  };
  material.customProgramCacheKey = () => `world-${key}`;
  return material;
}

function createFacadeTextures(): { atlas: DataArrayTexture; layout: DataTexture } {
  const atlas = new DataArrayTexture(paintAtlas(), TILE_SIZE, TILE_SIZE, LAYERS);
  atlas.wrapS = atlas.wrapT = RepeatWrapping;
  atlas.magFilter = LinearFilter;
  atlas.minFilter = LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  // Walls are mostly seen at a flat angle from the street.
  atlas.anisotropy = 8;
  atlas.needsUpdate = true;
  const layout = new DataTexture(layoutTable(), PERIOD, LAYOUT_COUNT * 3, RGBAIntegerFormat, UnsignedByteType);
  layout.internalFormat = 'RGBA8UI';
  layout.needsUpdate = true;
  return { atlas, layout };
}

export function createMaterials(): WorldMaterials {
  const uniforms: WorldUniforms = { uNight: { value: 0 }, uSky: { value: new Color() }, uWet: { value: 0 } };
  const facades = createFacadeTextures();
  const linear = (colors: readonly number[]): IUniform<Color[]> => ({ value: colors.map((c) => new Color(c)) });
  const walls = {
    uAtlas: { value: facades.atlas }, uLayout: { value: facades.layout }, uAccents: linear(ACCENTS), uFrames: linear(FRAMES),
  };
  const building = lambert({ ...uniforms, ...walls }, 'building', FACADE, 'wall');
  const ground = lambert({ ...uniforms }, 'ground', GROUND, 'none');
  const asphalt = lambert({ ...uniforms }, 'asphalt', ASPHALT, 'detail');
  const prop = lambert({ ...uniforms }, 'prop', PROP, 'none');
  // The flat layers share one plane. They are painted one over another before anything that stands on
  // them, which needs no depth and cannot flicker at a distance.
  for (const m of [ground, asphalt]) {
    m.depthTest = false;
    m.depthWrite = false;
  }
  const all = [building, ground, asphalt, prop, facades.atlas, facades.layout];
  return { building, ground, asphalt, prop, uniforms, dispose: () => all.forEach((m) => m.dispose()) };
}

export const UP = new Vector3(0, 1, 0);
