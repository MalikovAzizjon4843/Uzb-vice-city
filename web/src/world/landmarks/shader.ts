import { REAL_LANDMARK } from '../surface/shaders';
import { LAYER_SIZE, Layer, SCREEN_DEPTH } from './layers';

const size = (layer: Layer): string => `vec2(${LAYER_SIZE[layer].map((v) => v.toFixed(2)).join(', ')})`;

/** How much of a pixel a hand of a clock covers. `at` is the place on the dial from its middle, `turns` whole turns from the top. */
export const LANDMARK_FUNCTIONS = /* glsl */ `
float clockHand(vec2 at, float turns, float reach, float halfWidth, float pixel) {
  float angle = fract(turns) * 6.2831853;
  vec2 way = vec2(sin(angle), cos(angle));
  float along = dot(at, way), off = dot(at, vec2(way.y, -way.x));
  float outside = max(abs(off) - halfWidth, max(along - reach, -along - 0.05));
  return clamp(0.5 - outside / pixel, 0.0, 1.0);
}
`;

/**
 * Walls of famous buildings. vDetail: place on the tile. vLayer: which tile (layers.ts). vGlow: floodlight at night,
 * vLamp: its kind (Lamp in sculptor.ts).
 * Runs in the same place as the other shaders of materials.ts.
 */
export const LANDMARK = /* glsl */ `
int layer = int(vLayer + 0.5);
vec2 dx = dFdx(vDetail), dy = dFdy(vDetail);
vec4 t = textureGrad(uTiles, vec3(vDetail, float(layer)), dx, dy);
vec3 color = t.rgb;
float glass = t.a;
vec2 bay = floor(vDetail);
vec3 out3 = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
vec3 eye = normalize(cameraPosition - vWorld);

if (layer == ${Layer.Screen} || layer == ${Layer.Fins}) {
  // The wall lies behind the screen. Where the eye and the sun meet it is found by going on along their rays.
  vec2 metres = layer == ${Layer.Screen} ? ${size(Layer.Screen)} : ${size(Layer.Fins)};
  vec3 side = normalize(vec3(out3.z, 0.0, -out3.x));
  vec2 slant = vec2(dot(eye, side), eye.y) / max(dot(eye, out3), 0.18);
  vec2 behind = vDetail - slant * ${SCREEN_DEPTH.toFixed(2)} / metres;
  vec2 part = layer == ${Layer.Screen} ? vec2(0.5, 1.0) : vec2(0.25, 1.0);
  vec4 wall = textureGrad(uTiles, vec3(behind * part, float(layer + 1)), dx * part, dy * part);
  bay = floor(behind * part);
  float sunny = dot(uSun, out3);
  float shaded = 1.0;
  if (sunny > 0.02) {
    vec2 fall = vec2(dot(uSun, side), uSun.y) / max(sunny, 0.25);
    shaded = 0.55 + 0.45 * textureGrad(uTiles, vec3(behind + fall * ${SCREEN_DEPTH.toFixed(2)} / metres, float(layer)), dx, dy).a;
  }
  color = mix(color, wall.rgb * 0.8 * shaded, t.a);
  glass = wall.a * t.a;
}
color *= vColor.rgb;
if (layer == ${Layer.Clock}) {
  // Hands: turn from the top clockwise, length and half width, as shares of the tile.
  const vec3 gold = vec3(0.71, 0.38, 0.045);
  vec2 from = vDetail - 0.5;
  float pixel = max(length(vec2(length(dx), length(dy))), 1e-4);
  float hand = max(clockHand(from, uHours / 12.0, 0.21, 0.02, pixel), clockHand(from, uHours, 0.31, 0.013, pixel));
  color = mix(color, gold, max(hand, clamp((0.03 - length(from)) / pixel + 0.5, 0.0, 1.0)));
}

// Glazed bricks are blue and shine, plain ones are not.
float glaze = smoothstep(0.02, 0.16, max(color.b, color.g) - color.r) * (1.0 - glass);
float grazing = pow(1.0 - clamp(dot(eye, out3), 0.0, 1.0), 4.0);
float pick = hash(bay + vLayer * 7.0);
// Behind a screen there is little sky to mirror.
float open = layer == ${Layer.Screen} || layer == ${Layer.Fins} ? 0.35 : 1.0;
vec3 pane = mix(vec3(0.03, 0.045, 0.06), uSky, (0.14 + 0.12 * pick + 0.4 * grazing) * open);
#ifdef STANDARD
diffuseColor.rgb = mix(color, vec3(0.16, 0.17, 0.18), glass);
rough = mix(mix(0.82, 0.22, glaze), 0.05 + 0.08 * pick, glass);
metal = 0.75 * glass * open;
normal = normalize(normal + (viewMatrix * vec4(hash(bay + 3.0) - 0.5, hash(bay + 5.0) - 0.5, hash(bay + 9.0) - 0.5, 0.0)).xyz * 0.025 * glass);
${REAL_LANDMARK}
#else
diffuseColor.rgb = mix(color, pane, glass);
#endif
diffuseColor.a = 1.0;
#ifndef STANDARD
vec3 halfway = normalize(eye + uSun);
totalEmissiveRadiance += (uSky * (0.05 + 0.4 * grazing) + vec3(1.0, 0.93, 0.8) * pow(max(dot(halfway, out3), 0.0), 60.0) * 0.3) * glaze * (1.0 - uNight);
#endif
if (vLayer > ${Layer.Screen}.0 - 0.5 && layer != ${Layer.Concrete}) {
  // Rooms where someone is awake. A hall behind a tall window is always lit, below more than above.
  float lit = layer == ${Layer.Glazing} ? 0.75 - 0.5 * fract(vDetail.y) : step(layer == ${Layer.Lobby} ? 0.1 : 0.58, pick);
  vec3 warm = mix(vec3(1.0, 0.45, 0.13), vec3(1.0, 0.70, 0.36), fract(pick * 13.7));
  totalEmissiveRadiance += warm * (glass * lit * (0.4 + 0.35 * fract(pick * 5.1)) * uNight);
}
// Floodlight of sodium lamps, nearly white on what they are close to, or of white ones.
vec3 lamp = vLamp < 0.5 ? mix(vec3(1.0, 0.52, 0.16), vec3(1.0, 0.66, 0.30), vGlow) : vec3(1.0, 0.80, 0.56);
float lamps = vGlow;
if (vLamp > 1.5) {
  // One lamp every six metres at the foot of the wall. Its beam gets wider and weaker upwards.
  float along = dot(vWorld.xz, normalize(vec2(out3.z, -out3.x) + 1e-5));
  float off = (fract(along / 6.0) - 0.5) * 6.0;
  float wide = 0.7 + 0.075 * vWorld.y;
  lamps *= 0.35 + 1.1 * exp(-off * off / (wide * wide));
}
totalEmissiveRadiance += color * lamp * (lamps * uNight) * (1.0 - glass);
// Next to lamps the rest looks darker.
diffuseColor.rgb *= 1.0 - 0.6 * uNight;
// Less of the sky reaches the foot of a wall.
diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(-0.4, 2.4, vWorld.y));
`;
