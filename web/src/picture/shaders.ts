import { TO_SHOWN } from '../world/toneCurve';

/** Every pass is one triangle over the whole picture. */
export const FULL = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** From the depth of the scene back to places in front of the camera. uView: tangents of half the angles of view, near, far. */
const PLACE = /* glsl */ `
uniform highp sampler2D uDepth;
uniform vec4 uView;
float distanceOf(float depth) { return uView.z * uView.w / (uView.w - depth * (uView.w - uView.z)); }
vec3 placeOf(vec2 at, float away) { return vec3((at * 2.0 - 1.0) * uView.xy * away, -away); }
`;

/**
 * How much of the sky each place sees between the things around it, at half the size of the picture. After Jimenez and others,
 * "Practical Realtime Strategies for Accurate Indirect Occlusion". Gives the open share and the distance.
 */
export const OCCLUSION = /* glsl */ `
precision highp float;
${PLACE}
uniform vec2 uSize;
/** Metres. */
uniform float uReach;
in vec2 vUv;
out vec4 result;
const int TURNS = 2;
const int STEPS = 5;
/** Farther away it could not be seen. */
const float LAST = 160.0;
vec3 readPlace(vec2 at) { return placeOf(at, distanceOf(textureLod(uDepth, at, 0.0).r)); }
void main() {
  float depth = textureLod(uDepth, vUv, 0.0).r;
  float away = distanceOf(depth);
  result = vec4(1.0, away, 0.0, 1.0);
  float pixels = uReach / away / uView.y * 0.5 * uSize.y;
  if (away > LAST || pixels < 2.0) return;
  pixels = min(pixels, uSize.y * 0.16);
  vec3 p = placeOf(vUv, away);
  // The smaller of both steps in each direction, or edges would get a wrong slope.
  vec2 one = 1.0 / uSize;
  vec3 r = readPlace(vUv + vec2(one.x, 0.0)) - p, l = p - readPlace(vUv - vec2(one.x, 0.0));
  vec3 u = readPlace(vUv + vec2(0.0, one.y)) - p, d = p - readPlace(vUv - vec2(0.0, one.y));
  vec3 normal = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  vec3 view = normalize(-p);
  ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
  // Another turn and another start in each of 16 neighbours. The next pass takes their mean.
  float turn = float((((cell.x + cell.y) & 3) << 2) + (cell.x & 3)) / 16.0;
  float start = float((cell.y - cell.x) & 3) / 4.0;
  float open = 0.0;
  for (int i = 0; i < TURNS; i++) {
    float angle = (float(i) + turn) * 3.14159265 / float(TURNS);
    vec2 way = vec2(cos(angle), sin(angle));
    vec3 along = vec3(way, 0.0);
    vec3 across = normalize(cross(along, view));
    vec3 inPlane = normal - across * dot(normal, across);
    float share = max(length(inPlane), 1e-4);
    vec3 tangent = along - view * dot(along, view);
    float n = sign(dot(tangent, inPlane)) * acos(clamp(dot(inPlane, view) / share, -1.0, 1.0));
    vec2 horizon = vec2(-1.0);
    for (int s = 0; s < STEPS; s++) {
      float far = (float(s) + 0.25 + 0.75 * start) / float(STEPS);
      vec2 offset = way * max(far * far * pixels, float(s) + 1.0) * one;
      for (int side = 0; side < 2; side++) {
        vec3 to = readPlace(vUv + (side == 0 ? offset : -offset)) - p;
        float reach = length(to);
        float high = dot(to, view) / max(reach, 1e-4);
        high = mix(high, -1.0, smoothstep(0.5 * uReach, uReach, reach));
        if (side == 0) horizon.x = max(horizon.x, high); else horizon.y = max(horizon.y, high);
      }
    }
    float h0 = -acos(clamp(horizon.y, -1.0, 1.0)), h1 = acos(clamp(horizon.x, -1.0, 1.0));
    h0 = n + max(h0 - n, -1.5707963);
    h1 = n + min(h1 - n, 1.5707963);
    open += share * 0.25 * ((-cos(2.0 * h0 - n) + cos(n) + 2.0 * h0 * sin(n)) + (-cos(2.0 * h1 - n) + cos(n) + 2.0 * h1 * sin(n)));
  }
  open = clamp(open / float(TURNS), 0.0, 1.0);
  result.r = mix(open, 1.0, smoothstep(0.6 * LAST, LAST, away));
}`;

/** The mean of 4 x 4 neighbours at the same distance. */
export const OCCLUSION_BLUR = /* glsl */ `
precision highp float;
uniform sampler2D uOpen;
in vec2 vUv;
out vec4 result;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(uOpen, 0) - 1;
  float away = texelFetch(uOpen, at, 0).g, sum = 0.0, weights = 0.0;
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    vec2 t = texelFetch(uOpen, clamp(at + ivec2(x, y), ivec2(0), last), 0).rg;
    float weight = max(0.001, 1.0 - abs(t.g - away) / (0.05 * away + 0.05));
    sum += t.r * weight;
    weights += weight;
  }
  result = vec4(sum / weights, away, 0.0, 1.0);
}`;

/** Puts occlusion and haze over the scene. */
export const COMPOSE = /* glsl */ `
precision highp float;
${PLACE}
uniform sampler2D uScene;
uniform sampler2D uOpen;
uniform sampler2D uRing;
uniform mat3 uTurn;
/** Near, far and thin haze, see Air in contracts/world.ts. */
uniform vec3 uHaze;
uniform float uOcclusion;
/** How much brighter lamps are than they are drawn. Only a mirror needs to know, because it spreads them. */
uniform float uLamps;
in vec2 vUv;
out vec4 result;
void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  vec3 light = texelFetch(uScene, pixel, 0).rgb;
  float depth = texelFetch(uDepth, pixel, 0).r;
  if (depth < 1.0) {
    float away = distanceOf(depth);
    if (uOcclusion > 0.0) {
      // The half-sized picture, without its neighbours that belong to something else.
      vec2 size = vec2(textureSize(uOpen, 0)), at = vUv * size - 0.5, f = fract(at);
      ivec2 base = ivec2(floor(at)), last = ivec2(size) - 1;
      float sum = 0.0, weights = 0.0;
      for (int i = 0; i < 4; i++) {
        ivec2 step = ivec2(i & 1, i >> 1);
        vec2 t = texelFetch(uOpen, clamp(base + step, ivec2(0), last), 0).rg;
        vec2 near = mix(1.0 - f, f, vec2(step));
        float weight = (near.x * near.y + 0.01) / (0.02 + abs(t.g - away) / away);
        sum += t.r * weight;
        weights += weight;
      }
      float open = sum / weights;
      // Only the light of the sky is taken away. What is bright is lit by the sun or shines itself.
      float strong = smoothstep(0.35, 1.6, max(light.r, max(light.g, light.b)));
      light *= mix(1.0, open, uOcclusion * (1.0 - 0.75 * strong));
    }
    if (uLamps > 0.0) {
      // Red ones look darker than they are.
      float most = max(light.r, max(light.g, light.b)), least = min(light.r, min(light.g, light.b));
      light *= 1.0 + uLamps * smoothstep(0.8, 1.7, most + 0.35 * (most - least) * step(2.0 * light.g, light.r));
    }
    vec3 place = placeOf(vUv, away);
    float far = length(place);
    vec3 way = uTurn * place;
    float haze = max(smoothstep(uHaze.x, uHaze.y, far), 1.0 - exp(-far * uHaze.z));
    light = mix(light, textureLod(uRing, vec2(atan(way.z, way.x) * 0.15915494, 0.5), 0.0).rgb, haze);
  }
  result = vec4(light, 1.0);
}`;

/** Half the size with 13 samples, after Jimenez, "Next Generation Post Processing in Call of Duty: Advanced Warfare". */
export const BLOOM_DOWN = /* glsl */ `
precision highp float;
uniform sampler2D uFrom;
uniform bool uFirst;
in vec2 vUv;
out vec4 result;
vec3 read(vec2 offset) {
  vec3 c = min(textureLod(uFrom, vUv + offset / vec2(textureSize(uFrom, 0)), 0.0).rgb, vec3(40.0));
  // One very bright pixel must not flicker as a big spot.
  return uFirst ? c / (1.0 + 0.25 * max(c.r, max(c.g, c.b))) : c;
}
void main() {
  vec3 inner = read(vec2(-1, -1)) + read(vec2(1, -1)) + read(vec2(-1, 1)) + read(vec2(1, 1));
  vec3 cross4 = read(vec2(-2, 0)) + read(vec2(2, 0)) + read(vec2(0, -2)) + read(vec2(0, 2));
  vec3 corners = read(vec2(-2, -2)) + read(vec2(2, -2)) + read(vec2(-2, 2)) + read(vec2(2, 2));
  vec3 c = inner * 0.125 + cross4 * 0.0625 + corners * 0.03125 + read(vec2(0)) * 0.125;
  result = vec4(uFirst ? c / max(1.0 - 0.25 * max(c.r, max(c.g, c.b)), 0.1) : c, 1.0);
}`;

/** Twice the size, softly, added to what is there. */
export const BLOOM_UP = /* glsl */ `
precision highp float;
uniform sampler2D uFrom;
in vec2 vUv;
out vec4 result;
void main() {
  vec2 one = 1.0 / vec2(textureSize(uFrom, 0));
  vec3 sum = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    sum += textureLod(uFrom, vUv + vec2(x, y) * one, 0.0).rgb * float((2 - abs(x)) * (2 - abs(y)));
  }
  result = vec4(sum / 16.0, 1.0);
}`;

/** Glow, colours, tone mapping. The only pass that draws on the screen. */
export const FINISH = /* glsl */ `
precision highp float;
uniform sampler2D uLight;
uniform sampler2D uGlow;
uniform float uGlowShare;
uniform vec3 uGain;
uniform vec3 uLift;
uniform vec3 uGamma;
uniform float uSaturation;
uniform float uVignette;
uniform float uExposure;
in vec2 vUv;
out vec4 result;
${TO_SHOWN}
void main() {
  vec3 light = texelFetch(uLight, ivec2(gl_FragCoord.xy), 0).rgb;
  if (uGlowShare > 0.0) light = mix(light, textureLod(uGlow, vUv, 0.0).rgb, uGlowShare);
  vec2 off = vUv - 0.5;
  light *= 1.0 - uVignette * smoothstep(0.1, 0.55, dot(off, off));
  vec3 c = toShown(light * uGain, uExposure);
  c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  c = pow(clamp(c * (1.0 - uLift) + uLift, 0.0, 1.0), uGamma);
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation);
  // Noise of less than one step hides the edges between steps in the sky.
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  result = vec4(c + (noise - 0.5) / 255.0, 1.0);
}`;
