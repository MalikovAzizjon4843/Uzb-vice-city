import { Tile } from '../build/facades';
import { Ground, RoadBed } from '../build/ground';
import { GroundLayer } from '../groundTextures';
import { CRACK_METRES, GRAIN_METRES, Grain, SOFT_TEXELS } from './paint';

/** Cracks and holes have real depth up to this distance, metres. */
const DEEP_UNTIL = 15;

/** Close-up surfaces on a wall or on the ground. */
export const GRAIN = /* glsl */ `
uniform highp sampler2DArray uGrain;
uniform sampler2D uSoft;
// The same kind of thing as noise(), for one look at a texture instead of four sums. Not fine enough for slopes.
float soft(vec2 p) {
  vec2 i = floor(p), f = p - i;
  return textureLod(uSoft, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${SOFT_TEXELS}.0, 0.0).r;
}
const float GRAIN_METRES[${GRAIN_METRES.length}] = float[](${GRAIN_METRES.map((m) => m.toFixed(2)).join(', ')});
// Slope, shade around 1, height. p in metres.
vec4 grainAt(int kind, vec2 p, vec2 dx, vec2 dy) {
  float per = 1.0 / GRAIN_METRES[kind];
  vec4 t = textureGrad(uGrain, vec3(p * per, float(kind)), dx * per, dy * per);
  return vec4(t.rg * 2.0 - 1.0, t.b * 2.0, t.a);
}
`;

/** What water does to the ground, and the picture of what stands on it, drawn from below (picture/wetMirror.ts). */
export const WATER = /* glsl */ `
uniform sampler2D uMirror;
// One texel of the screen, how much of the mirror shows, height of the mirror in texels.
uniform vec4 uMirrorView;
uniform float uRain;
uniform float uTime;
// Rings of drops that fall into standing water.
vec2 rings(vec2 at) {
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 p = at * (i == 0 ? 3.1 : 4.7) + float(i) * 17.3, cell = floor(p);
    float own = hash(cell), t = uTime * (1.1 + 0.6 * own) + own * 9.0;
    vec2 away = fract(p) - 0.3 - 0.4 * vec2(hash(cell + floor(t)), hash(cell.yx + floor(t) + 3.0));
    float far = length(away), age = fract(t);
    sum += away / max(far, 0.02) * sin((far - age * 0.42) * 55.0) * smoothstep(0.09, 0.0, abs(far - age * 0.42)) * (1.0 - age);
  }
  return sum;
}
// low: how readily water stays here, 0..1. first: how soon the place dries. Returns a film and standing water.
vec2 waterAt(float low, float first) {
  float film = smoothstep(0.0, 0.42, uWet - 0.3 * first * (1.0 - uWet));
  float level = 1.02 - 0.50 * smoothstep(0.12, 1.0, uWet);
  return vec2(film, smoothstep(level, level + 0.07, low) * smoothstep(0.1, 0.2, uWet));
}
// What a wet surface mirrors. The rougher it is, the longer the picture is drawn towards the eye.
vec3 wetLight(vec3 around, vec3 normal, float rough) {
  float share = uMirrorView.z * (1.0 - smoothstep(0.42, 0.62, rough));
  if (share <= 0.0) return around;
  vec3 flat1 = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec2 bend = (normal - flat1).xy;
  vec2 uv = gl_FragCoord.xy * uMirrorView.xy;
  uv = vec2(1.0 - uv.x - bend.x * 0.35, uv.y + bend.y * 0.6);
  float reach = 2.3 * rough * rough + 0.0015;
  float level = max(0.0, log2(reach * uMirrorView.w * 0.2));
  vec3 sum = vec3(0.0);
  float weights = 0.0;
  for (int i = -5; i <= 5; i++) {
    float s = float(i) / 5.0, w = exp(-2.2 * s * s);
    sum += min(textureLod(uMirror, clamp(uv + vec2(0.0, s * reach), 0.002, 0.998), level).rgb, 40.0) * w;
    weights += w;
  }
  return mix(around, sum / weights, share);
}
`;

/** Where a road is broken. All of it is found by place, so that lines on it break at the same spots. */
const DAMAGE = /* glsl */ `
uniform sampler2D uCracks;
// Middle, radius and depth of the hole in this square, no radius for none. They are rare.
vec4 holeNear(vec2 at) {
  vec2 cell = floor(at / 21.0);
  if (hash(cell + 41.0) > 0.17) return vec4(0.0);
  float size = 0.24 + 0.26 * hash(cell + 43.0);
  return vec4((cell + 0.15 + 0.7 * vec2(hash(cell + 47.0), hash(cell + 53.0))) * 21.0, size, 0.045);
}
float crackShare(vec2 at) { return smoothstep(0.66, 0.77, soft(at * 0.047 + 3.0) * 0.72 + soft(at * 0.21 + 9.0) * 0.28); }
float holeShape(vec2 at, vec4 hole) {
  if (hole.z <= 0.0) return 0.0;
  vec2 q = at - hole.xy;
  float ragged = 0.75 + 0.35 * soft(at * 5.0) + 0.16 * soft(at * 19.0);
  return 1.0 - smoothstep(0.62, 1.0, length(q * vec2(1.0, 0.8)) / (hole.z * ragged));
}
// Metres below the road.
float depthAt(vec2 at, float cracks, vec4 hole, vec2 dx, vec2 dy) {
  float deep = cracks > 0.0 ? textureGrad(uCracks, at / ${CRACK_METRES}.0, dx, dy).r * cracks * 0.022 : 0.0;
  float bowl = holeShape(at, hole);
  return max(deep, bowl * hole.w * (0.8 + 0.3 * soft(at * 14.0)));
}
`;
export const ROAD = `${GRAIN}${WATER}${DAMAGE}`;

/** The same place in materials.ts as ASPHALT, with the same inputs, for the Ultra level. */
export const REAL_ASPHALT = /* glsl */ `
vec2 at = vWorld.xz;
vec2 dx = dFdx(at), dy = dFdy(at);
vec2 size = max(fwidth(vDetail.xy), 1e-4);
float code = floor(vCode + 0.5);
float lanes = mod(code, 16.0);
float style = mod(floor(code / 16.0), 8.0);
int bed = int(mod(floor(code / 128.0), 8.0));
float seed = floor(code / 1024.0);
bool isLine = style > 0.5 && (style < 3.5 || style > 5.5);
bool isPaved = isLine || bed == ${RoadBed.Asphalt};
float across = vDetail.x;
float alpha = 1.0;
vec2 slope = vec2(0.0);
vec3 toEye = cameraPosition - vWorld;
float far = length(toEye);
toEye /= far;
// How readily water stays, and how soon it goes.
float low = 0.0, first = 0.0;
float wide = soft(at * 0.06 + seed), middle = soft(at * 0.6);
float crackPart = 0.0, deep = 0.0, bowl = 0.0;

if (isPaved) {
  // Far away a crack is thinner than a pixel.
  crackPart = far < 70.0 ? crackShare(at) * (1.0 - smoothstep(45.0, 70.0, far)) : 0.0;
  vec4 hole = far < 70.0 ? holeNear(at) : vec4(0.0);
  vec2 cdx = dx / ${CRACK_METRES}.0, cdy = dy / ${CRACK_METRES}.0;
  float depth = 1.0 - smoothstep(${(DEEP_UNTIL * 0.6).toFixed(1)}, ${DEEP_UNTIL}.0, far);
  bool isNear = hole.z > 0.0 && distance(at, hole.xy) < hole.z * 1.6 + 0.2;
  if (!isNear) hole = vec4(0.0);
  if (depth > 0.0 && (crackPart > 0.01 || isNear)) {
    // Follows the view into the ground.
    float floor1 = isNear ? 0.05 : 0.023;
    vec2 way = -toEye.xz / max(toEye.y, 0.16) * depth;
    float before = 0.0, last = 0.0, at1 = 0.0;
    for (int i = 1; i <= 14; i++) {
      float d = floor1 * float(i) / 14.0;
      float h = depthAt(at + way * d, crackPart, hole, cdx, cdy);
      if (h <= d) { at1 = mix(before, d, clamp((last - before) / max((last - before) + (d - h), 1e-5), 0.0, 1.0)); break; }
      before = at1 = d;
      last = h;
    }
    at += way * at1;
  }
  deep = depthAt(at, crackPart, hole, cdx, cdy);
  bowl = holeShape(at, hole);
  if (deep > 0.0005 && far < ${DEEP_UNTIL}.0) {
    const float e = 0.006;
    slope += vec2(depthAt(at + vec2(e, 0.0), crackPart, hole, cdx, cdy) - deep, depthAt(at + vec2(0.0, e), crackPart, hole, cdx, cdy) - deep) / e * 0.45 * depth;
  }
}
float crack = deep > 0.0 ? smoothstep(0.002, 0.018, deep) * (1.0 - bowl) : 0.0;
vec4 fine = grainAt(${Grain.Asphalt}, at, dx, dy);
// Turned, so that the two never repeat together.
const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
vec4 lumps = grainAt(${Grain.Uneven}, TURN * at, TURN * dx, TURN * dy);
lumps.rg = lumps.rg * TURN;
float closeBy = 1.0 - smoothstep(20.0, 60.0, far);

if (isLine) {
  float paint;
  if (style < 1.5) paint = line(across, 0.07, size.x);
  else if (style < 2.5) paint = line(abs(across) - 0.16, 0.07, size.x);
  else if (style < 3.5) paint = line(across, 0.07, size.x) * band(fract(vDetail.y / 9.0), 0.333, 0.667, size.y / 9.0);
  else if (style < 6.5) paint = band(fract(across), 0.25, 0.75, size.x);
  else paint = clamp((0.5 - abs(across)) / size.x + 0.5, 0.0, 1.0);
  // Old paint: gone from whole stretches, flaked off lumps and high stones, and none over a crack.
  float age = soft(at * 0.13 + 21.0) * 0.6 + soft(at * 0.9) * 0.4;
  float left = 1.0 - smoothstep(0.34, 0.74, age) * 0.9;
  float flakes = (lumps.a - 0.55) * 1.3 + (fine.a - 0.45) * 0.5 + (soft(at * 7.0) - 0.5) * 0.9 + (soft(at * 31.0) - 0.5) * 0.5;
  float kept = smoothstep(-0.12, 0.12, left - 0.36 - flakes * (0.45 + 0.6 * age));
  diffuseColor.rgb = vec3(0.62, 0.61, 0.57) * (0.78 + 0.22 * fine.b) * mix(0.72, 1.04, soft(at * 1.7 + 4.0));
  alpha = paint * mix(0.10, 0.90, kept) * (1.0 - max(crack, bowl));
  slope += fine.rg * 0.10 * closeBy + lumps.rg * 0.10;
  rough = 0.68;
  low = 0.55 * hillsOf(at);
} else if (isPaved) {
  // Older than the tar of the lower levels: sun and dust have made it grey.
  vec3 tar = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))), 0.6) * vec3(1.66, 1.68, 1.70);
  vec3 color = tar * (0.74 + 0.20 * middle + 0.28 * wide) * mix(1.0, fine.b, 1.15) * mix(1.0, lumps.b, 0.7);
  slope += fine.rg * 0.24 * closeBy + lumps.rg * 0.26;
  rough = 0.93 - 0.08 * fine.a;
  low = hillsOf(at) + (0.5 - lumps.a) * 0.35 + (0.4 - fine.a) * 0.05;
  float half2 = vDetail.z;
  if (lanes > 0.5 && half2 > 1.2) {
    float width = 2.0 * half2 / lanes;
    float lane = (across + half2) / width;
    float inLane = (fract(lane) - 0.5) * width;
    float track = abs(abs(inLane) - 0.78 - 0.10 * (soft(vec2(vDetail.y * 0.07, floor(lane) + seed)) - 0.5));
    float used = 0.55 + 0.8 * soft(vec2(vDetail.y * 0.05, floor(lane) * 7.0 + seed));
    float rolled = exp(-track * track * 11.0) * used;
    // Tyres polish the stones and press the road down. The moon would draw stripes on dry ones.
    rough -= 0.17 * rolled * (1.0 - uNight * (1.0 - uWet));
    color *= 1.0 - 0.20 * rolled;
    slope *= 1.0 - 0.45 * rolled;
    low += 0.17 * rolled - 0.04;
    first = rolled;
    // Oil drips in the middle of a lane, most where cars wait.
    float drips = exp(-inLane * inLane * 7.0);
    float oil = drips * smoothstep(0.45, 0.8, soft(vec2(vDetail.y * 0.09, floor(lane) * 5.0 + seed + 2.0))) * 0.35;
    vec2 drop = floor(at * 1.1), off = fract(at * 1.1) - 0.3 - 0.4 * vec2(hash(drop + 61.0), hash(drop + 67.0));
    float spot = step(hash(drop + 71.0), 0.32 * drips);
    float radius = 0.06 + 0.20 * hash(drop + 73.0);
    oil = max(oil, spot * smoothstep(radius, radius * 0.45, length(off) + 0.05 * (soft(at * 17.0) - 0.5)) * 0.75);
    color *= 1.0 - 0.62 * oil;
    rough -= 0.28 * oil;
    // Mended places: another tar, smoother, a little higher, with a seam around.
    vec2 cell = vec2(floor(lane), floor(vDetail.y / 13.0));
    vec2 pick = cell * vec2(1.7, 1.0) + seed * 3.1;
    float chance = hash(pick);
    if (chance < 0.15) {
      vec2 reach = vec2(0.55 + 0.45 * hash(pick + 1.0), 0.8 + 2.2 * hash(pick + 2.0));
      reach.x = min(reach.x, width * 0.42);
      vec2 middle2 = vec2((hash(pick + 3.0) - 0.5) * (width - 2.0 * reach.x) * 0.8, 6.5 + (hash(pick + 4.0) - 0.5) * 5.0);
      vec2 q = abs(vec2(inLane, mod(vDetail.y, 13.0)) - middle2) - reach;
      float outside = max(q.x, q.y) + (soft(at * 3.0) - 0.5) * 0.09 + (soft(at * 23.0) - 0.5) * 0.02;
      float w = max(size.x, size.y);
      float inside = clamp(0.5 - outside / w, 0.0, 1.0);
      float seam = line(outside, 0.022 + 0.02 * soft(at * 6.0), w);
      color = mix(color, tar * (chance < 0.05 ? 1.12 : 0.60) * (0.88 + 0.24 * middle) * mix(1.0, fine.b, 0.7), inside * 0.88);
      color *= 1.0 - 0.55 * seam;
      rough = mix(rough - 0.07 * inside, 0.55, seam);
      slope *= 1.0 - 0.5 * inside;
      low -= 0.06 * inside;
    }
    // Manholes.
    vec2 spot2 = vec2(floor(lane), floor(vDetail.y / 41.0)) + seed * 1.3;
    if (hash(spot2 + 9.0) < 0.42 / lanes + 0.06) {
      vec2 q = vec2(inLane - (hash(spot2 + 5.0) - 0.5) * 1.1, mod(vDetail.y, 41.0) - 6.0 - 29.0 * hash(spot2 + 6.0));
      float r = length(q), w = max(size.x, size.y);
      float lid = clamp((0.33 - r) / w + 0.5, 0.0, 1.0);
      float pattern = band(fract(q.x * 9.0), 0.2, 0.8, size.x * 9.0) * band(fract(q.y * 9.0), 0.2, 0.8, size.y * 9.0);
      color = mix(color, vec3(0.085, 0.08, 0.075) * (0.7 + 0.7 * pattern), lid);
      color *= 1.0 - 0.5 * line(r - 0.36, 0.035, w);
      color = mix(color, tar * 1.1, 0.5 * clamp((0.52 - r) / w + 0.5, 0.0, 1.0) * clamp((r - 0.40) / w + 0.5, 0.0, 1.0));
      rough = mix(rough, 0.5, lid);
      metal = 0.6 * lid * (1.0 - uWet);
    }
  }
  // A crack is dark, a hole has gravel and sand at its bottom.
  color *= 1.0 - 0.8 * crack;
  vec3 sand = vec3(0.30, 0.25, 0.18) * (0.6 + 0.4 * lumps.b);
  color = mix(color, mix(tar * 0.5, sand, smoothstep(0.35, 0.9, bowl)) * mix(1.0, fine.b, 0.9), smoothstep(0.0, 0.4, bowl));
  rough = mix(rough, 0.95, max(crack, bowl));
  low += 0.6 * bowl + 0.2 * crack;
  // Dust and sand gather along the kerb, where the road also lies lowest.
  float edge = half2 - abs(across);
  float side = (0.35 + 0.65 * soft(vec2(vDetail.y * 0.11, seed + sign(across)))) * smoothstep(0.75, 0.05, edge + (middle - 0.5) * 0.7 + (lumps.a - 0.5) * 0.8) * step(1.2, half2);
  color = mix(color, vec3(0.31, 0.26, 0.19) * (0.75 + 0.25 * fine.b) * lumps.b, side * 0.62);
  rough = mix(rough, 0.96, side);
  slope *= 1.0 - 0.5 * side;
  low += 0.20 * smoothstep(1.3, 0.1, edge) * step(1.2, half2);
  diffuseColor.rgb = color;
} else {
  vec4 t = tile(${GroundLayer.Soil}, at, dx, dy);
  float middle3 = soft(at * 0.4);
  diffuseColor.rgb *= (0.78 + 0.3 * middle3) * t.b;
  if (bed == ${RoadBed.Gravel}) diffuseColor.rgb *= 0.75 + 0.6 * t.a;
  // Ruts.
  float rut = abs(abs(across) - 0.75);
  if (bed == ${RoadBed.Dirt}) diffuseColor.rgb *= 1.0 - 0.14 * exp(-rut * rut * 9.0);
  slope = t.rg * 0.45;
  low = hillsOf(at) + 0.2 * exp(-rut * rut * 9.0);
  alpha = 1.0 - smoothstep(vDetail.z - 0.5, vDetail.z, abs(across) + (soft(at * 1.7) - 0.5) * 0.7 + (0.5 - t.a) * 0.2);
  if (style > 0.5 && style < 4.5) {
    float sleeper = band(fract(vDetail.y / 0.65), 0.0, 0.4, size.y / 0.65) * line(across, 1.3, size.x);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.10, 0.085), sleeper * 0.7);
  }
}
if (style > 3.5 && style < 5.5) {
  float rail = line(abs(across) - 0.76, 0.05, size.x) * 0.85;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.31, 0.33), rail);
  rough = mix(rough, 0.35, rail);
}
diffuseColor.a = alpha;
if (uWet > 0.0) {
  vec2 water = waterAt(low, first);
  // Water darkens what soaks it up, fills the small hollows and hides the ground where it stands.
  diffuseColor.rgb *= mix(1.0, 0.55, water.x) * mix(1.0, 0.72, water.y);
  rough = mix(rough, 0.30 - 0.07 * first + 0.10 * (middle - 0.5), water.x);
  rough = mix(rough, 0.035, water.y);
  slope *= (1.0 - 0.55 * water.x) * (1.0 - water.y);
  if (uRain > 0.0 && water.x > 0.0 && far < 40.0) slope += rings(vWorld.xz) * uRain * (0.03 + 0.09 * water.y) * (1.0 - smoothstep(12.0, 40.0, far));
  if (isLine) diffuseColor.a *= 1.0 - 0.55 * water.y;
}
normal = bumped(slope);
// Smooth from tyres, so more of the light comes back than from paving.
totalEmissiveRadiance += diffuseColor.rgb * lampLight(vWorld.xz) * 1.6 * (1.0 - 0.35 * uWet);
`;

/** Wide shallow hollows. They are the same under a road, its lines and the paving beside it. */
export const HOLLOWS = /* glsl */ `
float hillsOf(vec2 at) { return soft(at * 0.13 + 5.0) * 0.52 + soft(at * 0.47) * 0.30 + soft(at * 1.7) * 0.10; }
`;

/** After the switch over the kinds of ground in GROUND (materials.ts): what the Ultra level changes. */
export const REAL_GROUND = /* glsl */ `
float far = length(cameraPosition - vWorld);
float closeBy = 1.0 - smoothstep(18.0, 50.0, far);
bool isStone = kind == ${Ground.Slabs} || kind == ${Ground.Pavement} || kind == ${Ground.Path};
bool isHard = isStone || kind == ${Ground.Kerb} || kind == ${Ground.Concrete} || kind == ${Ground.Asphalt} || kind == ${Ground.Court};
vec2 grain = vec2(0.0);
float low = hillsOf(at);
if (isStone) {
  bool isStrip = kind != ${Ground.Slabs};
  vec2 p = isStrip ? strip : at, px = isStrip ? sdx : dx, py = isStrip ? sdy : dy;
  // Each slab is cast on its own and lies a little askew.
  vec2 slab = floor(p / 0.4);
  float own = hash(slab + 5.0), other = hash(slab + 23.0);
  vec4 g = grainAt(${Grain.Paving}, p + own * 3.0, px, py);
  vec2 from = abs(fract(p / 0.4) - 0.5) * 0.4;
  float joint = smoothstep(0.186, 0.196, max(from.x, from.y)) * closeBy;
  float chip = smoothstep(0.255, 0.275, from.x + from.y - 0.12 * soft(p * 9.0)) * step(0.8, other) * closeBy;
  diffuseColor.rgb *= g.b * (0.90 + 0.20 * other) * (1.0 - 0.35 * joint) * (1.0 - 0.3 * chip);
  // Gum, spills and the grey of many soles.
  diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.5, 0.75, soft(at * 1.3 + 8.0));
  diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(0.62, 0.72, soft(at * 9.0)) * step(0.7, soft(at * 0.8 + 2.0)) * closeBy;
  grain = g.rg * 0.16 + (vec2(own, other) - 0.5) * 0.05 * (1.0 - joint);
  rough = 0.80 + 0.10 * other + 0.1 * joint;
  low += 0.12 * joint + (own - 0.5) * 0.16 - 0.05;
} else if (kind == ${Ground.Kerb}) {
  vec4 g = grainAt(${Grain.Concrete}, strip, sdx, sdy);
  float stone = floor(strip.y);
  diffuseColor.rgb *= g.b * (0.84 + 0.28 * hash(vec2(stone, 7.0)));
  // Tyres and splashes blacken the foot. Edges get knocked off.
  float foot = 1.0 - smoothstep(0.0, 0.13, vWorld.y + (soft(strip * 4.0) - 0.5) * 0.09);
  diffuseColor.rgb *= 1.0 - 0.42 * foot;
  float knocked = smoothstep(0.62, 0.72, soft(strip * vec2(9.0, 5.0) + 3.0)) * smoothstep(0.08, 0.14, vWorld.y);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.22, 1.16, 1.06), knocked * 0.6);
  normal = normalize(normal + (viewMatrix * vec4(g.r + knocked * 0.5, 0.0, g.g, 0.0)).xyz * 0.16 * closeBy);
  rough = 0.86;
  low = 0.0;
} else if (isHard) {
  bool isCast = kind == ${Ground.Concrete};
  vec4 g = grainAt(isCast ? ${Grain.Concrete} : ${Grain.Asphalt}, at, dx, dy), u = grainAt(${Grain.Uneven}, at.yx, dx.yx, dy.yx);
  diffuseColor.rgb *= mix(1.0, g.b, 0.8) * mix(1.0, u.b, kind == ${Ground.Court} ? 0.2 : 0.7);
  grain = g.rg * 0.2 * closeBy + u.gr * 0.18;
  rough = kind == ${Ground.Court} ? 0.75 : 0.9;
  low += (0.5 - u.a) * 0.35;
}
if (kind != ${Ground.Kerb}) normal = bumped((slope * (isStone ? 0.5 : isHard ? 0.3 : 1.0) + grain) * (1.0 - water));
`;

/** The end of GROUND on the Ultra level. */
export const REAL_GROUND_WATER = /* glsl */ `
if (water <= 0.0 && uWet > 0.0) {
  vec2 pool = waterAt(low - (isStone ? 0.03 : 0.0), 0.3);
  if (!isHard) pool = vec2(pool.x * 0.8, 0.0);
  diffuseColor.rgb *= mix(1.0, isHard ? 0.62 : 0.72, pool.x) * mix(1.0, 0.75, pool.y);
  // Grass and soil drink the water. Only stone shines.
  rough = mix(rough, isHard ? 0.36 : 0.75, pool.x);
  rough = mix(rough, 0.035, pool.y);
  if (kind != ${Ground.Kerb}) {
    vec2 bump = (slope * (isStone ? 0.5 : isHard ? 0.3 : 1.0) + grain) * (1.0 - 0.5 * pool.x) * (1.0 - pool.y);
    if (isHard && uRain > 0.0 && far < 40.0) bump += rings(at) * uRain * (0.03 + 0.09 * pool.y) * (1.0 - smoothstep(12.0, 40.0, far));
    normal = bumped(bump);
  }
}
`;

/** Plaster, brick, cast panels and tiles of a wall that vDetail measures in bays and floors. */
export const REAL_WALL = /* glsl */ `
float farWall = length(cameraPosition - vWorld);
if (farWall < 90.0) {
  float near1 = 1.0 - smoothstep(45.0, 90.0, farWall);
  vec3 out3 = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  vec3 along = normalize(vec3(out3.z, 1e-5, -out3.x));
  vec2 metres = vec2(dot(vWorld, along), vWorld.y);
  vec2 mdx = dFdx(metres), mdy = dFdy(metres);
  // Bays and floors in a metre, with the direction in which they are counted.
  vec2 per = vec2(dot(vec2(dx.x, dy.x), vec2(mdx.x, mdy.x)) / max(dot(vec2(mdx.x, mdy.x), vec2(mdx.x, mdy.x)), 1e-9), dot(vec2(dx.y, dy.y), vec2(mdx.y, mdy.y)) / max(dot(vec2(mdx.y, mdy.y), vec2(mdx.y, mdy.y)), 1e-9));
  bool isBrick = tile == ${Tile.BrickWall}u || (tile >= ${Tile.BrickWindow}u && tile <= ${Tile.BrickDoor}u) || tile == ${Tile.MonumentWall}u || tile == ${Tile.MonumentNiche}u;
  bool isCast = tile == ${Tile.PanelWall}u || (tile >= ${Tile.PanelWindow}u && tile <= ${Tile.PanelNaqsh}u) || tile == ${Tile.Fins}u;
  bool isTile = tile == ${Tile.StoneWall}u || (tile >= ${Tile.CivicBase}u && tile <= ${Tile.CivicDoor}u) || tile == ${Tile.ScreenBase}u || tile == ${Tile.Lobby}u;
  // What is painted lighter sticks out: bricks from their joints, frames from the wall, the wall from the glass.
  const vec4 RISE = vec4(1.0, -0.15, 1.15, 1.05);
  float e = max(0.013, 0.7 * max(length(mdx), length(mdy)));
  float here = dot(part, RISE);
  vec2 rise = vec2(
    dot(textureGrad(uAtlas, vec3(vDetail + vec2(e * per.x, 0.0), float(tile)), dx, dy), RISE),
    dot(textureGrad(uAtlas, vec3(vDetail + vec2(0.0, e * per.y), float(tile)), dx, dy), RISE)) - here;
  vec2 lean = isSign ? vec2(0.0) : clamp(-rise * (isBrick ? 0.028 : 0.02) / e, -0.9, 0.9);
  vec4 g = grainAt(isCast ? ${Grain.Concrete} : isTile ? ${Grain.Paving} : ${Grain.Plaster}, metres + seed, mdx, mdy);
  float bare = clamp(part.r * 1.4, 0.0, 1.0) * near1;
  // Hollow and swollen places, which a low sun shows.
  float sag = noise(metres * 1.1 + seed) , sag2 = noise(metres * 1.1 + seed + vec2(0.1, 0.0)) - sag, sag3 = noise(metres * 1.1 + seed + vec2(0.0, 0.1)) - sag;
  lean += (g.rg * (isTile ? 0.05 : isBrick ? 0.20 : 0.15) - vec2(sag2, sag3) * (isTile ? 0.1 : 0.3)) * bare;
  // Every polished tile and pane hangs a little differently, so its reflections break.
  normal = normalize(normal + (viewMatrix * vec4(along * lean.x + vec3(0.0, lean.y, 0.0), 0.0)).xyz * near1);
  float pane2 = part.g * near1;
  normal = normalize(normal + (viewMatrix * vec4(along * sag2 + vec3(0.0, sag3, 0.0), 0.0)).xyz * 0.10 * pane2);
  diffuseColor.rgb *= mix(1.0, g.b, bare * (isTile ? 0.35 : 0.75));
  rough = mix(rough, isTile ? 0.42 + 0.2 * g.b : isBrick ? 0.90 : isCast ? 0.80 + 0.08 * g.b : 0.93, clamp(part.r * 1.4, 0.0, 1.0));
}
// Rain runs down the lower part of a wall and darkens it.
if (uWet > 0.0) {
  float soaked = uWet * smoothstep(1.9, 0.0, vWorld.y + 1.6 * (noise(vec2(vDetail.x * 6.0, 1.0)) - 0.3)) * (1.0 - part.g);
  diffuseColor.rgb *= 1.0 - 0.32 * soaked;
  rough = mix(rough, 0.45, 0.8 * soaked);
}
`;

/** Walls of famous buildings: the relief of what tileAtlas.ts paints. */
export const REAL_LANDMARK = /* glsl */ `
float farWall = length(cameraPosition - vWorld);
if (farWall < 120.0 && glass < 0.9) {
  float near1 = 1.0 - smoothstep(60.0, 120.0, farWall);
  vec3 along = normalize(vec3(out3.z, 1e-5, -out3.x));
  vec2 metres = vec2(dot(vWorld, along), vWorld.y);
  vec2 mdx = dFdx(metres), mdy = dFdy(metres);
  vec2 per = vec2(dot(vec2(dx.x, dy.x), vec2(mdx.x, mdy.x)) / max(dot(vec2(mdx.x, mdy.x), vec2(mdx.x, mdy.x)), 1e-9), dot(vec2(dx.y, dy.y), vec2(mdx.y, mdy.y)) / max(dot(vec2(mdx.y, mdy.y), vec2(mdx.y, mdy.y)), 1e-9));
  float e = max(0.012, 0.7 * max(length(mdx), length(mdy)));
  const vec3 LIGHT = vec3(0.3, 0.6, 0.1);
  float here = sqrt(dot(t.rgb, LIGHT));
  vec2 rise = vec2(
    sqrt(dot(textureGrad(uTiles, vec3(vDetail + vec2(e * per.x, 0.0), float(layer)), dx, dy).rgb, LIGHT)),
    sqrt(dot(textureGrad(uTiles, vec3(vDetail + vec2(0.0, e * per.y), float(layer)), dx, dy).rgb, LIGHT))) - here;
  // Domes lean back, and there the tiles are glazed and flat anyway.
  float upright = 1.0 - smoothstep(0.2, 0.6, abs(out3.y));
  vec4 g = grainAt(${Grain.Plaster}, metres, mdx, mdy);
  vec2 lean = clamp(-rise * 0.03 / e, -0.7, 0.7) + g.rg * 0.12 * (1.0 - glaze);
  normal = normalize(normal + (viewMatrix * vec4(along * lean.x + vec3(0.0, lean.y, 0.0), 0.0)).xyz * near1 * upright * (1.0 - glass));
  diffuseColor.rgb *= mix(1.0, g.b, 0.5 * near1 * upright * (1.0 - glaze) * (1.0 - glass));
}
`;
