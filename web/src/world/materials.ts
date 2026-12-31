import type { IUniform, Material, Object3D, Texture, WebGLRenderer } from 'three';
import {
  AlwaysDepth, Color, CustomBlending, DataArrayTexture, DataTexture, DecrementStencilOp, EqualStencilFunc, GreaterEqualStencilFunc,
  IncrementStencilOp, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, MeshStandardMaterial, OneFactor, RGBAIntegerFormat,
  RepeatWrapping, SRGBColorSpace, ShaderChunk, ShaderMaterial,
  UnsignedByteType, Vector2, Vector3, Vector4, ZeroFactor,
} from 'three';
import { ACCENTS, FRAMES, LAYOUT_COUNT, PERIOD, TALL, Tile, layoutTable } from './build/facades';
import { DITCH, Ground, PAVEMENT_WIDTH, RoadBed } from './build/ground';
import { GroundLight, LIGHT_SPAN } from './groundLight';
import { GroundLayer, SLABS, createGroundTexture } from './groundTextures';
import { LANDMARK, LANDMARK_FUNCTIONS } from './landmarks/shader';
import { LAYER_COUNT } from './landmarks/layers';
import { TILE, paintTiles } from './landmarks/tileAtlas';
import { HOLLOWS, REAL_ASPHALT, REAL_GROUND, REAL_GROUND_WATER, REAL_WALL, ROAD, GRAIN } from './surface/shaders';
import type { SurfacePaint } from './surface/paint';
import { paintSurfaces } from './surface/paint';
import { LAYERS, SIGN_COUNT, TILE_SIZE, WALL_GAIN, paintAtlas } from './facadeAtlas';

/** Values shared by all world shaders, changed in place by the sky. */
export interface WorldUniforms {
  /** 0 by day, 1 at night. */
  readonly uNight: IUniform<number>;
  /** Colour that water and glass reflect. */
  readonly uSky: IUniform<Color>;
  /** Water on the ground, 0..1. */
  readonly uWet: IUniform<number>;
  /** Falling now, 0..1. */
  readonly uRain: IUniform<number>;
  /** Seconds, for rings on puddles. */
  readonly uTime: IUniform<number>;
  /** From the ground to the sun or the moon. */
  readonly uSun: IUniform<Vector3>;
  /** Hours since midnight, for the hands of clocks. */
  readonly uHours: IUniform<number>;
}

/** Those of the level in use. `setRealistic` exchanges them. */
export interface WorldMaterials {
  readonly building: Material;
  readonly ground: Material;
  /** The same for the bare ground under all blocks. The only flat thing that writes depth. */
  readonly plain: Material;
  readonly asphalt: Material;
  /** Counts, before anything flat is drawn, how often each pixel gets asphalt. Seen only on the Ultra level. */
  readonly cover: Material;
  readonly prop: Material;
  /** Famous buildings, see landmarks/. */
  readonly landmark: Material;
  /** Paints these layers of the landmark texture. Without it landmarks are black. */
  paintLandmarks(layers: ReadonlySet<number>): void;
  /** Physical materials for the Ultra level, also on everything that is already in the scene. They mirror `around`. */
  setRealistic(realistic: boolean, scene: Object3D, renderer: WebGLRenderer, around: Texture): void;
  /** What wet ground of the Ultra level mirrors, null for nothing but the sky. `share` fades it in. */
  setMirror(picture: Texture | null, screen: Vector2, share: number): void;
  readonly light: GroundLight;
  readonly uniforms: WorldUniforms;
  dispose(): void;
}

/** Drawing order of the flat layers. Everything else has 0 and is drawn later. */
export const RenderOrder = { Sky: -10, Cover: -9.5, Plain: -9, Ground: -8, Asphalt: -7, Markings: -6.5, Contact: -4 } as const;

/** Ground and roads are on it too, for the map of where grass grows (plants/grass.ts). */
export const GRASS_LAYER = 5;

/** How much brighter than its own colour the ground is under a lamp. */
const LAMP_GAIN = '4.2';

export const COMMON = /* glsl */ `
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
float noise3(vec3 p) {
  float i = floor(p.y), f = p.y - i;
  return mix(noise(p.xz + i * vec2(37.0, 17.0)), noise(p.xz + (i + 1.0) * vec2(37.0, 17.0)), f * f * (3.0 - 2.0 * f));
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
int row = cell.y < 0.5 ? 0 : cell.y > levels - (levels > ${TALL}.0 - 0.5 ? 2.5 : 1.5) ? 2 : 1;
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
  vec3 pane = mix(vec3(0.03, 0.045, 0.06), uSky * mix(vec3(1.0), 0.45 + 1.3 * accent, 0.45 * gloss), 0.16 + (0.12 + 0.2 * gloss) * pick + 0.16 * gloss + (0.2 + 0.4 * gloss) * grazing);
  // Some have their curtains drawn.
  float curtain = step(0.72, fract(pick * 7.3)) * (1.0 - gloss) * (isShop || tile == ${Tile.LatticeStar}u || tile == ${Tile.LatticeRings}u ? 0.0 : 1.0);
  pane = mix(pane, vec3(0.42, 0.38, 0.32), curtain * 0.55);
#ifdef STANDARD
  // Glass is dark and mirrors the sky. No two panes hang quite straight.
  float clear = part.g * (1.0 - 0.8 * curtain);
  pane = mix(mix(vec3(0.15, 0.16, 0.17), 0.2 + 0.5 * accent, 0.5 * gloss), vec3(0.42, 0.38, 0.32), curtain * 0.55);
  rough = mix(mix(0.9, 0.55, part.b), 0.05 + 0.1 * pick, part.g);
  metal = 0.75 * clear;
  normal = normalize(normal + (viewMatrix * vec4(pick - 0.5, fract(pick * 3.7) - 0.5, fract(pick * 9.1) - 0.5, 0.0)).xyz * 0.03 * part.g);
#endif
  diffuseColor.rgb = (diffuseColor.rgb * (part.r * ${WALL_GAIN.toFixed(1)}) + accent * part.a) * dirt + frame * part.b + pane * part.g;
#ifdef STANDARD
${REAL_WALL}
#endif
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

/** Reading the ground tiles (groundTextures.ts) without the eye finding that they repeat, and street light on the ground. */
const TILES = /* glsl */ `
uniform highp sampler2DArray uTiles;
uniform sampler2D uLamps;
// Slope, shade around 1, extra. p in metres.
vec4 tile(int layer, vec2 p, vec2 dx, vec2 dy) {
  float size = layer == ${GroundLayer.Asphalt} || layer == ${GroundLayer.Concrete} ? 4.0 : layer == ${GroundLayer.Slabs} ? 3.2 : layer == ${GroundLayer.Soil} ? 3.5 : 2.4;
  vec2 uv = p / size;
  dx /= size;
  dy /= size;
  vec4 t;
  if (layer == ${GroundLayer.Slabs}) {
    // Joints have to stay in line, so here each slab gets its own shade instead.
    t = textureGrad(uTiles, vec3(uv, float(layer)), dx, dy);
    float far = smoothstep(0.02, 0.2, max(length(dx), length(dy)));
    float own = hash(floor(uv * ${SLABS}.0) + 17.0);
    t.b += (own - 0.5) * 0.16 * (1.0 - far) + (step(0.93, own) * -0.10) * (1.0 - far);
  } else {
    // Wide patches of the same tile, each moved by another distance, fade into each other.
    // After "Texture repetition" by Inigo Quilez.
    float k = noise(p * 0.11 + float(layer) * 9.0) * 8.0;
    float i = floor(k), f = k - i;
    vec4 a = textureGrad(uTiles, vec3(uv + sin(vec2(3.0, 7.0) * i), float(layer)), dx, dy);
    vec4 b = textureGrad(uTiles, vec3(uv + sin(vec2(3.0, 7.0) * (i + 1.0)), float(layer)), dx, dy);
    t = mix(a, b, smoothstep(0.2, 0.8, f - 0.2 * (a.b - b.b)));
  }
  return vec4(t.rg * 2.0 - 1.0, t.b * 2.0, t.a);
}
vec3 bumped(vec2 slope) {
  return normalize((viewMatrix * vec4(slope.x, 1.0, slope.y, 0.0)).xyz);
}
// Lamps and shop windows. No light of three.js, only brighter ground (groundLight.ts).
vec3 lampLight(vec2 at) {
  float light = texture2D(uLamps, at / ${LIGHT_SPAN}.0).r;
  return vec3(1.0, 0.68, 0.36) * light * uNight * ${LAMP_GAIN};
}
`;

/** Everything flat but carriageways. vDetail and the code: see `Ground` in build/ground.ts. */
const GROUND = /* glsl */ `
int kind = int(vCode + 0.5);
vec2 at = vWorld.xz;
vec2 dx = dFdx(at), dy = dFdy(at);
vec2 strip = vDetail.xy;
vec2 sdx = dFdx(strip), sdy = dFdy(strip);
float wide = noise(at * 0.045), middle = noise(at * 0.35);
float alpha = 1.0;
float water = 0.0;
vec2 slope = vec2(0.0);
vec3 color = diffuseColor.rgb;
float d = abs(strip.x) - vDetail.z;
float pixel = max(length(vec2(sdx.x, sdy.x)), 1e-4);

if (kind == ${Ground.Soil}) {
  vec4 t = tile(${GroundLayer.Soil}, at, dx, dy);
  // Bare ground is never one colour: trodden places, gravel, and weeds where nobody walks.
  float weeds = smoothstep(0.50, 0.72, noise(at * 0.06 + 31.0) * 0.7 + middle * 0.3);
  vec3 earth = color * mix(vec3(0.80, 0.77, 0.74), vec3(1.06, 1.04, 1.0), wide) * (0.86 + 0.28 * middle);
  earth = mix(earth, vec3(0.36, 0.34, 0.31), t.a * 0.45);
  color = earth * t.b;
  slope = t.rg;
  if (weeds > 0.01) {
    vec4 g = tile(${GroundLayer.Grass}, at, dx, dy);
    float share = smoothstep(0.0, 0.25, weeds * 1.1 - 0.75 + g.a * 0.6);
    color = mix(color, mix(vec3(0.24, 0.27, 0.10), vec3(0.36, 0.33, 0.17), middle) * g.b, share * 0.85);
    slope = mix(slope, g.rg, share);
  }
  alpha = smoothstep(0.0, 0.3, 1.0 - vDetail.x - (1.0 - t.a) * 0.35 - 0.2 * middle * step(0.001, vDetail.x) + 0.3 * step(vDetail.x, 0.001));
} else if (kind == ${Ground.Grass} || kind == ${Ground.Verge} || kind == ${Ground.VergeWithDitch}) {
  vec4 g = tile(${GroundLayer.Grass}, at, dx, dy);
  // Mown lawn with yellow and lush places.
  color *= mix(mix(vec3(1.25, 1.08, 0.75), vec3(0.78, 0.92, 0.80), wide), vec3(1.0), 0.35) * (0.82 + 0.36 * middle) * g.b;
  slope = g.rg;
  // Worn places show the soil.
  float worn = smoothstep(0.62, 0.9, noise(at * 0.13 + 7.0) * 0.75 + noise(at * 0.9) * 0.35 - g.a * 0.25);
  float edge = vDetail.x;
  if (kind != ${Ground.Grass}) {
    worn = max(worn, smoothstep(0.45, 0.7, noise(at * 0.08 + 3.0) + 0.25 * middle - g.a * 0.2));
    edge = smoothstep(3.6, 5.6, d);
  }
  if (worn > 0.01) {
    vec4 t = tile(${GroundLayer.Soil}, at, dx, dy);
    color = mix(color, vec3(0.40, 0.33, 0.23) * t.b * (0.8 + 0.4 * middle), worn);
    slope = mix(slope, t.rg, worn);
  }
  // Tall blades reach farther than short ones.
  alpha = 1.0 - smoothstep(-0.15, 0.15, edge * 1.3 - 0.15 - g.a * 0.75 - 0.25 * (middle - 0.5));
  if (edge <= 0.0) alpha = 1.0;
  if (kind == ${Ground.VergeWithDitch} && d < ${DITCH.to + 0.12}) {
    // A concrete channel. It is painted, and its walls are found by following the view into it.
    const float from = ${DITCH.from.toFixed(2)}, to = ${DITCH.to.toFixed(2)}, rim = 0.12;
    vec4 c = tile(${GroundLayer.Concrete}, strip, sdx, sdy);
    vec3 stone = vec3(0.44, 0.42, 0.38) * c.b * (0.8 + 0.3 * middle);
    float open = clamp((d - from - rim) / pixel + 0.5, 0.0, 1.0) * clamp((to - rim - d) / pixel + 0.5, 0.0, 1.0);
    // Slabs lead over it now and then.
    float bridge = band(fract(strip.y / 23.0), 0.0, 0.07, max(length(vec2(sdx.y, sdy.y)), 1e-4) / 23.0);
    open *= 1.0 - bridge;
    vec3 inside = stone;
    if (open > 0.0) {
      // Which way the number d grows on the ground.
      float det = dx.x * dy.y - dx.y * dy.x;
      vec2 out2 = vec2(sdx.x * dy.y - sdy.x * dx.y, sdy.x * dx.x - sdx.x * dy.x) / (abs(det) < 1e-9 ? 1e-9 : det) * sign(strip.x);
      vec3 ray = normalize(vWorld - cameraPosition);
      float across = dot(ray.xz, out2), down = max(-ray.y, 0.02);
      const float depth = 0.42, level = 0.30;
      float x0 = d - from - rim, room = to - from - 2.0 * rim;
      float end = across > 0.0 ? (room - x0) / max(across, 1e-3) : x0 / max(-across, 1e-3);
      float sink = min(end * down, level);
      bool isWater = end * down > level;
      inside = isWater ? vec3(0.055, 0.06, 0.04) : stone * mix(0.5, 0.12, min(1.0, sink / level * 1.3));
      if (isWater) {
        float ripple = noise(vec2(strip.y * 3.0, d * 9.0));
        totalEmissiveRadiance += uSky * open * (0.10 + 0.12 * ripple);
      }
    }
    float channel = clamp((d - from) / pixel + 0.5, 0.0, 1.0) * clamp((to - d) / pixel + 0.5, 0.0, 1.0);
    color = mix(color, mix(stone, inside, open), channel);
    slope = mix(slope, c.rg * 0.5, channel);
    alpha = 1.0;
  }
} else if (kind == ${Ground.Slabs} || kind == ${Ground.Pavement} || kind == ${Ground.Path}) {
  bool isStrip = kind != ${Ground.Slabs};
  vec4 t = isStrip ? tile(${GroundLayer.Slabs}, strip, sdx, sdy) : tile(${GroundLayer.Slabs}, at, dx, dy);
  // Reddish and grey fields, and dirt that people carry around.
  color *= mix(vec3(0.96, 0.93, 0.90), vec3(1.0, 1.0, 1.02), smoothstep(0.35, 0.65, noise(at * 0.03 + 11.0)));
  color *= (0.80 + 0.22 * wide + 0.16 * middle) * t.b;
  rough = 0.72 + 0.25 * t.a;
  // Weeds and earth in the joints.
  color = mix(color, vec3(0.20, 0.19, 0.12), t.a * 0.55 * smoothstep(0.35, 0.75, noise(at * 0.2 + 5.0)));
  slope = t.rg * 0.7;
  if (isStrip) {
    float over = kind == ${Ground.Path} ? d : d - ${PAVEMENT_WIDTH.toFixed(2)};
    if (kind == ${Ground.Pavement}) {
      // A narrow border stone on the outer side.
      float border = band(over, -0.14, 0.0, pixel);
      color = mix(color, vec3(0.42, 0.40, 0.36) * t.b, border * 0.7);
    }
    // Earth lies on the edge.
    float dirt = smoothstep(-0.55, 0.05, over + (middle - 0.5) * 0.7);
    color = mix(color, vec3(0.44, 0.38, 0.27) * t.b, dirt * 0.55);
    if (kind == ${Ground.Path}) alpha = 1.0 - smoothstep(-0.14, 0.0, over + 0.12 * (noise(at * 3.0) - 0.4));
  }
} else if (kind == ${Ground.Kerb}) {
  vec4 c = tile(${GroundLayer.Concrete}, strip, sdx, sdy);
  float joint = band(fract(strip.y), 0.0, 0.025, max(length(vec2(sdx.y, sdy.y)), 1e-4));
  color *= (0.75 + 0.35 * middle) * c.b * (1.0 - 0.45 * joint);
} else if (kind == ${Ground.Asphalt} || kind == ${Ground.Court} || kind == ${Ground.Concrete}) {
  int layer = kind == ${Ground.Concrete} ? ${GroundLayer.Concrete} : ${GroundLayer.Asphalt};
  vec4 t = tile(layer, at, dx, dy);
  color *= (0.80 + 0.25 * wide + 0.18 * middle) * mix(1.0, t.b, kind == ${Ground.Court} ? 0.4 : 0.8);
  float cracked = t.a * smoothstep(0.55, 0.75, noise(at * 0.09)) * (kind == ${Ground.Court} ? 0.3 : 1.0);
  color *= 1.0 - 0.6 * cracked;
  slope = t.rg * 0.5;
  rough = 0.85;
} else {
  water = 1.0;
}
diffuseColor.rgb = color;
diffuseColor.a = alpha;
#ifdef STANDARD
${REAL_GROUND}
#else
if (kind != ${Ground.Kerb}) normal = bumped(slope * (1.0 - water));
#endif
vec3 eye = normalize(cameraPosition - vWorld);
float grazing = pow(1.0 - clamp(eye.y, 0.0, 1.0), 4.0);
if (water > 0.0) {
  float ripple = noise(at * 1.7) * 0.6 + noise(at * 4.1) * 0.4;
#ifdef STANDARD
  rough = 0.06;
  normal = bumped((vec2(ripple, noise(at * 1.9 + 40.0)) - 0.5) * 0.12);
  diffuseColor.rgb *= 0.5;
#else
  totalEmissiveRadiance += uSky * (0.06 + 0.06 * ripple + 0.6 * grazing);
  diffuseColor.rgb *= (0.9 + 0.2 * wide) * (1.0 - 0.6 * grazing);
#endif
}
#ifdef STANDARD
${REAL_GROUND_WATER}
#else
diffuseColor.rgb *= 1.0 - 0.28 * uWet * (1.0 - water);
rough = mix(rough, min(rough, 0.45), uWet);
#endif
totalEmissiveRadiance += diffuseColor.rgb * lampLight(at) * (1.0 - water);
`;

/**
 * Carriageways, and in another mesh the lines on them. vDetail: metres to the right of the middle, metres along, half
 * the width. The code: `roadCode` in build/ground.ts. The Ultra level has its own, see surface/shaders.ts.
 */
const ASPHALT = /* glsl */ `
vec2 at = vWorld.xz;
vec2 dx = dFdx(at), dy = dFdy(at);
vec2 size = max(fwidth(vDetail.xy), 1e-4);
float code = floor(vCode + 0.5);
float lanes = mod(code, 16.0);
float style = mod(floor(code / 16.0), 8.0);
int bed = int(mod(floor(code / 128.0), 8.0));
float seed = floor(code / 1024.0);
bool isLine = style > 0.5 && (style < 3.5 || style > 5.5);
float across = vDetail.x;
float alpha = 1.0;
vec2 slope = vec2(0.0);

if (isLine) {
  float paint;
  if (style < 1.5) paint = line(across, 0.07, size.x);
  else if (style < 2.5) paint = line(abs(across) - 0.16, 0.07, size.x);
  else if (style < 3.5) paint = line(across, 0.07, size.x) * band(fract(vDetail.y / 9.0), 0.333, 0.667, size.y / 9.0);
  else paint = band(fract(across), 0.25, 0.75, size.x);
  vec4 t = tile(${GroundLayer.Asphalt}, at, dx, dy);
  // Tyres have rubbed it off the higher stones.
  float worn = smoothstep(0.35, 0.8, noise(at * 0.5) * 0.6 + noise(at * 2.3) * 0.4) * 0.5;
  diffuseColor.rgb = vec3(0.70, 0.70, 0.67) * (0.85 + 0.15 * t.b);
  alpha = paint * clamp(0.92 - worn * (0.35 + 0.8 * (t.b - 0.85)), 0.0, 1.0);
  slope = t.rg * 0.3;
} else if (bed == ${RoadBed.Asphalt}) {
  vec4 t = tile(${GroundLayer.Asphalt}, at, dx, dy);
  float wide = noise(at * 0.06 + seed), middle = noise(at * 0.6);
  vec3 color = diffuseColor.rgb * (0.80 + 0.16 * middle + 0.22 * wide) * t.b;
  float cracked = t.a * smoothstep(0.66, 0.84, noise(at * 0.075 + 3.0));
  slope = t.rg * 0.5;
  float half2 = vDetail.z;
  if (lanes > 0.5 && half2 > 1.2) {
    float width = 2.0 * half2 / lanes;
    float lane = (across + half2) / width;
    float inLane = (fract(lane) - 0.5) * width;
    // Two dark tracks in each lane, and a little oil between them.
    float track = abs(abs(inLane) - 0.78);
    float used = 0.6 + 0.8 * noise(vec2(vDetail.y * 0.05, floor(lane) * 7.0 + seed));
    color *= 1.0 - (0.15 * exp(-track * track * 18.0) + 0.07 * exp(-inLane * inLane * 9.0)) * used;
    // Mended places: darker, smooth, with a seam of tar around.
    vec2 cell = vec2(floor(lane), floor(vDetail.y / 13.0));
    vec2 pick = cell * vec2(1.7, 1.0) + seed * 3.1;
    float chance = hash(pick);
    if (chance < 0.13) {
      vec2 reach = vec2(0.55 + 0.45 * hash(pick + 1.0), 0.8 + 2.2 * hash(pick + 2.0));
      reach.x = min(reach.x, width * 0.42);
      vec2 middle2 = vec2((hash(pick + 3.0) - 0.5) * (width - 2.0 * reach.x) * 0.8, 6.5 + (hash(pick + 4.0) - 0.5) * 5.0);
      vec2 q = abs(vec2(inLane, mod(vDetail.y, 13.0)) - middle2) - reach;
      float outside = max(q.x, q.y) + (noise(at * 3.0) - 0.5) * 0.07;
      float w = max(size.x, size.y);
      float inside = clamp(0.5 - outside / w, 0.0, 1.0);
      float seam = line(outside, 0.03, w);
      color = mix(color, diffuseColor.rgb * (chance < 0.05 ? 1.12 : 0.70) * (0.9 + 0.2 * middle) * mix(1.0, t.b, 0.6), inside * 0.85);
      color *= 1.0 - 0.45 * seam;
      cracked *= 1.0 - inside;
    }
    // Manholes.
    vec2 spot = vec2(floor(lane), floor(vDetail.y / 41.0)) + seed * 1.3;
    if (hash(spot + 9.0) < 0.42 / lanes + 0.06) {
      vec2 q = vec2(inLane - (hash(spot + 5.0) - 0.5) * 1.1, mod(vDetail.y, 41.0) - 6.0 - 29.0 * hash(spot + 6.0));
      float r = length(q), w = max(size.x, size.y);
      float lid = clamp((0.33 - r) / w + 0.5, 0.0, 1.0);
      float pattern = band(fract(q.x * 9.0), 0.2, 0.8, size.x * 9.0) * band(fract(q.y * 9.0), 0.2, 0.8, size.y * 9.0);
      color = mix(color, vec3(0.085, 0.08, 0.075) * (0.7 + 0.7 * pattern), lid);
      color *= 1.0 - 0.5 * line(r - 0.36, 0.035, w);
      color = mix(color, diffuseColor.rgb * 1.25, 0.5 * clamp((0.52 - r) / w + 0.5, 0.0, 1.0) * clamp((r - 0.40) / w + 0.5, 0.0, 1.0));
      cracked *= 1.0 - lid;
    }
  }
  // Dust and sand collect along the kerb.
  float side = smoothstep(half2 - 0.9, half2 - 0.05, abs(across) + (middle - 0.5) * 0.5) * step(1.2, half2);
  color = mix(color, vec3(0.26, 0.23, 0.18) * t.b, side * 0.45);
  diffuseColor.rgb = color * (1.0 - 0.5 * cracked);
} else {
  vec4 t = tile(${GroundLayer.Soil}, at, dx, dy);
  float middle = noise(at * 0.4);
  diffuseColor.rgb *= (0.78 + 0.3 * middle) * t.b;
  if (bed == ${RoadBed.Gravel}) diffuseColor.rgb *= 0.75 + 0.6 * t.a;
  // Ruts.
  float rut = abs(abs(across) - 0.75);
  if (bed == ${RoadBed.Dirt}) diffuseColor.rgb *= 1.0 - 0.14 * exp(-rut * rut * 9.0);
  slope = t.rg;
  alpha = 1.0 - smoothstep(vDetail.z - 0.5, vDetail.z, abs(across) + (noise(at * 1.7) - 0.5) * 0.7 + (0.5 - t.a) * 0.2);
  if (style > 0.5) {
    if (style < 4.5) {
      float sleeper = band(fract(vDetail.y / 0.65), 0.0, 0.4, size.y / 0.65) * line(across, 1.3, size.x);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.10, 0.085), sleeper * 0.7);
    }
  }
}
if (style > 3.5 && style < 5.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.31, 0.33), line(abs(across) - 0.76, 0.05, size.x) * 0.85);
diffuseColor.a = alpha;
normal = bumped(slope);
if (uWet > 0.0) {
  // A film of water everywhere and puddles in the low places. They reflect the sky colour, not the scene.
  float hollow = noise(vWorld.xz * 0.11) * 0.65 + noise(vWorld.xz * 0.43) * 0.35;
  float puddle = smoothstep(0.76 - 0.26 * uWet, 0.92 - 0.26 * uWet, hollow) * smoothstep(0.1, 0.5, uWet);
  float fresnel = 0.04 + 0.7 * pow(1.0 - clamp(normalize(cameraPosition - vWorld).y, 0.0, 1.0), 4.0);
  float mirror = fresnel * mix(0.35 * uWet, 1.0, puddle);
  normal = normalize(mix(normal, bumped(vec2(0.0)), puddle));
  diffuseColor.rgb *= (1.0 - 0.45 * uWet) * (1.0 - 0.35 * puddle) * (1.0 - mirror);
  totalEmissiveRadiance += (uSky + lampLight(at) * 0.35) * mirror;
}
// Smooth from tyres, so more of the light comes back than from paving.
totalEmissiveRadiance += diffuseColor.rgb * lampLight(at) * 1.6;
`;

/** Alpha 0 marks parts that shine at night, half marks leaves, which differ from tree to tree. */
const PROP = /* glsl */ `
if (vColor.a < 0.25) totalEmissiveRadiance += diffuseColor.rgb * uNight * 1.6;
bool isLeaf = vColor.a > 0.25 && vColor.a < 0.75;
diffuseColor.a = 1.0;
if (isLeaf) {
  // Clumps of leaves, dark between them, and a ragged outline where the crown turns away.
  float far = length(cameraPosition - vWorld);
  float clumps = noise3(vWorld * 1.9) * 0.45 + noise3(vWorld.zxy * 5.7) * 0.55;
  clumps = smoothstep(0.22, 0.78, clumps);
  float close = 1.0 - smoothstep(40.0, 110.0, far);
  float facing = abs(dot(normal, normalize(vViewPosition)));
  if (facing < 0.55 * (1.0 - clumps) * close) discard;
  rough = 0.7;
  diffuseColor.rgb *= mix(1.0, 0.42 + 1.15 * clumps, 0.35 + 0.65 * close);
  normal = normalize(normal + (viewMatrix * vec4(clumps - 0.5, 0.0, 0.5 - clumps, 0.0)).xyz * 0.9 * close);
  // At night the glow of the city hardly reaches them.
  diffuseColor.rgb *= 1.0 - 0.5 * uNight;
}
`;
const PROP_VERTEX = /* glsl */ `
#ifdef USE_INSTANCING
if (color.a > 0.25 && color.a < 0.75) {
  float own = fract(sin(dot(floor(instanceMatrix[3].xz * 8.0), vec2(12.9898, 78.233))) * 43758.5453);
  vColor.rgb *= mix(vec3(0.80, 0.86, 0.80), vec3(1.16, 1.06, 0.92), own);
}
#endif
`;

/** What a vertex carries to the fragment shader: names of varyings, filled from `detail`. */
const INPUTS = {
  prop: { declare: '', attribute: '', fill: PROP_VERTEX },
  flat: {
    declare: 'varying vec3 vDetail;\nflat varying float vCode;', attribute: 'attribute vec4 detail;',
    fill: 'vDetail = detail.xyz;\nvCode = detail.w;',
  },
  // Codes are the same on a whole wall. Interpolation would only add errors.
  wall: {
    declare: 'varying vec2 vDetail;\nflat varying vec2 vWall;', attribute: 'attribute vec4 detail;',
    fill: 'vDetail = detail.xy;\nvWall = detail.zw;',
  },
  landmark: {
    declare: 'varying vec2 vDetail;\nflat varying float vLayer;\nvarying float vGlow;\nflat varying float vLamp;', attribute: 'attribute vec4 detail;',
    fill: 'vDetail = detail.xy;\nvLayer = detail.z;\nvLamp = detail.w;\nvGlow = color.a;',
  },
} as const;

const WALL_UNIFORMS = /* glsl */ `
uniform highp sampler2DArray uAtlas;
uniform highp usampler2D uLayout;
uniform vec3 uAccents[${ACCENTS.length}];
uniform vec3 uFrames[${FRAMES.length}];
`;

const LIBRARY: Readonly<Record<keyof typeof INPUTS, string>> = {
  prop: '', wall: WALL_UNIFORMS, flat: TILES,
  landmark: `uniform highp sampler2DArray uTiles;\nuniform vec3 uSun;\nuniform float uHours;\n${LANDMARK_FUNCTIONS}`,
};


/** What the Ultra level adds, see surface/shaders.ts. */
const REAL_LIBRARY: Readonly<Record<keyof typeof INPUTS, string>> = { prop: '', wall: GRAIN, landmark: GRAIN, flat: `${ROAD}${HOLLOWS}` };
// The moon would lay a white path over a wet street, which no city shows.
const WET_LIGHT = '\nreflectedLight.directSpecular *= 1.0 - uNight;\nradiance = wetLight(radiance, geometryNormal, material.roughness);';
/** Road paint of the traffic module comes as copies of one square. */
const PLACE_OF_COPY = '\n#ifdef USE_INSTANCING\ninstanceMatrix *\n#endif\n';

/** Texture level of the surroundings that a fully rough surface reads. They have 256 texels on a side on the Ultra level. */
const ROUGH_LEVEL = 7;
/** The same way as in vehicle/model/carMaterial.ts. */
export const MIRROR = /* glsl */ `
uniform samplerCube uAround;
vec3 aroundLight(vec3 view, vec3 normal, float rough) {
  // Rough surfaces see more of what is in front of them.
  vec3 away = normalize(mix(reflect(-view, normal), normal, rough * rough * rough * rough));
  vec3 light = textureLod(uAround, normalize((vec4(away, 0.0) * viewMatrix).xyz), sqrt(rough) * ${ROUGH_LEVEL.toFixed(1)} - 0.4).rgb;
  // The eye takes most of the blue of the sky out of a dull surface, or roads in the shade would look like water.
  return mix(light, vec3(dot(light, vec3(0.2126, 0.7152, 0.0722))), 0.75 * smoothstep(0.2, 0.7, rough));
}`;

/** `realistic` is the physical one. The fragment then also sets `rough` and `metal` and leaves painted reflections out. */
function material(uniforms: Record<string, IUniform>, key: string, fragment: string, input: keyof typeof INPUTS, realistic: boolean): Material {
  const { declare, attribute, fill } = INPUTS[input];
  const material = realistic ? new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }) : new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const varyings = `varying vec3 vWorld;\n${declare}\n`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${varyings}${attribute}`)
      // Colours are stored as sRGB, where eight bits are enough for dark ones too.
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2));')
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>\nvWorld = (modelMatrix * ${realistic && input === 'flat' ? PLACE_OF_COPY : ''}vec4(transformed, 1.0)).xyz;\n${fill}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${varyings}${COMMON}${LIBRARY[input]}${realistic ? REAL_LIBRARY[input] : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nfloat rough = 0.9, metal = 0.0;\n${fragment}`);
    if (!realistic) return;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${MIRROR}`)
      .replace('#include <lights_physical_fragment>', 'roughnessFactor = rough;\nmetalnessFactor = metal;\n#include <lights_physical_fragment>')
      .replace('#include <lights_fragment_maps>', `${ShaderChunk.lights_fragment_maps}\nradiance = aroundLight(geometryViewDir, geometryNormal, material.roughness);${input === 'flat' ? WET_LIGHT : ''}`);
  };
  material.customProgramCacheKey = () => `world-${key}-${realistic}`;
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

function createLandmarkTexture(): DataArrayTexture {
  const texture = new DataArrayTexture(new Uint8Array(4), 1, 1, 1);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  return texture;
}

interface MaterialSet extends Pick<WorldMaterials, 'building' | 'ground' | 'plain' | 'asphalt' | 'prop' | 'landmark'> {}

/** Only for asphalt that hides what is under it: tracks and railways have soft edges. */
function createCover(): Material {
  const cover = new ShaderMaterial({
    vertexShader: /* glsl */ `
attribute vec4 detail;
void main() {
  bool isPaved = mod(floor(detail.w / 128.0), 8.0) == ${RoadBed.Asphalt}.0;
  gl_Position = isPaved ? projectionMatrix * modelViewMatrix * vec4(position, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
}`,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
    colorWrite: false, depthFunc: AlwaysDepth,
    // A little nearer than the endless ground, which is then left out too.
    polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4,
    stencilWrite: true, stencilZPass: IncrementStencilOp,
  });
  cover.visible = false;
  return cover;
}

export function createMaterials(): WorldMaterials {
  const uniforms: WorldUniforms = { uNight: { value: 0 }, uSky: { value: new Color() }, uWet: { value: 0 }, uRain: { value: 0 }, uTime: { value: 0 }, uSun: { value: new Vector3(0, 1, 0) }, uHours: { value: 0 } };
  const facades = createFacadeTextures();
  const linear = (colors: readonly number[]): IUniform<Color[]> => ({ value: colors.map((c) => new Color(c)) });
  const walls = {
    uAtlas: { value: facades.atlas }, uLayout: { value: facades.layout }, uAccents: linear(ACCENTS), uFrames: linear(FRAMES),
  };
  const tiles = createGroundTexture();
  const light = new GroundLight();
  const flat = { ...uniforms, uTiles: { value: tiles }, uLamps: { value: light.texture } };
  // Of the Ultra level.
  const grain: IUniform<Texture | null> = { value: null }, cracks: IUniform<Texture | null> = { value: null }, soft: IUniform<Texture | null> = { value: null };
  const mirror: IUniform<Texture | null> = { value: null }, mirrorView = { value: new Vector4() };
  let paint: SurfacePaint | null = null;
  const landmarkTiles = createLandmarkTexture();
  const around: IUniform<Texture | null> = { value: null };
  const createSet = (realistic: boolean): MaterialSet => {
    const surface = realistic ? { uGrain: grain, uCracks: cracks, uSoft: soft, uMirror: mirror, uMirrorView: mirrorView } : {};
    const make = (own: object, key: string, fragment: string, input: keyof typeof INPUTS): Material => material({ ...uniforms, ...own, ...surface, ...(realistic && { uAround: around }) }, key, fragment, input, realistic);
    const set = {
      building: make(walls, 'building', FACADE, 'wall'),
      ground: make(flat, 'ground', GROUND, 'flat'),
      plain: make(flat, 'ground', GROUND, 'flat'),
      asphalt: make(flat, 'asphalt', realistic ? REAL_ASPHALT : ASPHALT, 'flat'),
      prop: make({}, 'prop', PROP, 'prop'),
      landmark: make({ uTiles: { value: landmarkTiles } }, 'landmark', LANDMARK, 'landmark'),
    };
    // The flat layers share one plane. They are painted one over another before anything that stands on
    // them, which needs no depth and cannot flicker at a distance.
    for (const m of [set.ground, set.asphalt]) {
      m.depthTest = false;
      m.depthWrite = false;
      // Soft edges. `transparent` would move them behind everything that stands on the ground.
      m.blending = CustomBlending;
      m.blendSrcAlpha = ZeroFactor;
      m.blendDstAlpha = OneFactor;
    }
    return set;
  };
  const sets = [createSet(false), createSet(true)] as const;
  // Streets lie over the ground and over each other, up to five deep at a junction, and the shader of the Ultra level is
  // dear. So the stencil first counts the layers of asphalt. Then the ground is left out under them, and each layer that
  // others will cover only takes one off the count. The last one is always drawn.
  const cover = createCover();
  sets[1].ground.setValues({ stencilWrite: true, stencilFunc: EqualStencilFunc, stencilRef: 0 });
  sets[1].asphalt.setValues({ stencilWrite: true, stencilFunc: GreaterEqualStencilFunc, stencilRef: 1, stencilFail: DecrementStencilOp });
  let current = sets[0];
  const all = [cover, ...sets.flatMap((set) => Object.values(set) as Material[]), landmarkTiles, facades.atlas, facades.layout, tiles, light];
  const paintLandmarks = (layers: ReadonlySet<number>): void => {
    // Its memory on the graphics card has the size of the first upload.
    landmarkTiles.dispose();
    landmarkTiles.image = { data: paintTiles(layers), width: TILE, height: TILE, depth: LAYER_COUNT };
    landmarkTiles.needsUpdate = true;
  };
  const setMirror = (picture: Texture | null, screen: { x: number; y: number }, share: number): void => {
    mirror.value = picture;
    mirrorView.value.set(1 / Math.max(1, screen.x), 1 / Math.max(1, screen.y), picture ? share : 0, (picture?.image as { height: number } | undefined)?.height ?? 1);
  };
  const setRealistic = (realistic: boolean, scene: Object3D, renderer: WebGLRenderer, mirrored: Texture): void => {
    around.value = mirrored;
    const next = sets[realistic ? 1 : 0];
    if (next === current) return;
    const exchange = new Map((Object.keys(current) as (keyof MaterialSet)[]).map((key) => [current[key], next[key]]));
    current = next;
    cover.visible = realistic;
    if (realistic) paint = paintSurfaces(renderer);
    else {
      paint?.dispose();
      paint = null;
      setMirror(null, mirrorView.value, 0);
    }
    grain.value = paint?.grain ?? null;
    cracks.value = paint?.cracks ?? null;
    soft.value = paint?.soft ?? null;
    scene.traverse((o) => {
      if (o instanceof Mesh) o.material = exchange.get(o.material as Material) ?? o.material;
    });
  };
  return {
    get building() { return current.building; },
    get ground() { return current.ground; },
    get plain() { return current.plain; },
    get asphalt() { return current.asphalt; },
    cover,
    get prop() { return current.prop; },
    get landmark() { return current.landmark; },
    setRealistic, setMirror, paintLandmarks, light, uniforms,
    dispose: () => {
      all.forEach((m) => m.dispose());
      paint?.dispose();
    },
  };
}

export const UP = new Vector3(0, 1, 0);
