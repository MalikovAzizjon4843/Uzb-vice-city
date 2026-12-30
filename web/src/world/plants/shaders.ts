import { COMMON } from '../materials';

/** Up to here a tree is drawn leaf by leaf, then with a tenth of the cards, then as a picture. Metres from the camera. */
export const NEAR = 44;
export const MIDDLE = 112;
/** One model turns into the next one over this many metres, pixel by pixel. */
export const BLEND = 9;
/** Each tree changes at another distance, or a wall of change would move through a park. */
export const SPREAD = 8;
/** Pictures of each model from this many sides. */
export const VIEWS = 16;

/**
 * Wind and level of detail, the same for colour and shadow. `plant`: how open the place is, a number for each card, how much
 * the wind moves it, and leaf or bark, see tools/blender/shapes.py.
 */
export const PLANT_VERTEX_HEAD = /* glsl */ `
attribute vec4 plant;
uniform vec3 uEye;
uniform vec3 uSun;
uniform vec2 uWind;
uniform float uTime;
varying vec4 vPlant;
varying vec2 vAt;
varying vec3 vWorld;
varying float vKeep;
varying float vOwn;
varying float vBent;
float ownOf(vec2 root) { return fract(sin(dot(floor(root * 8.0), vec2(12.9898, 78.233))) * 43758.5453); }
/** Above 0: this share of the pixels of the simpler model. */
float changeAt(float from, vec2 root, float own) { return clamp((distance(root, uEye.xz) - from - own * ${SPREAD.toFixed(1)}) / ${BLEND.toFixed(1)}, 0.0, 1.0); }
`;

/** After begin_vertex. Moves the vertex in metres of the world, then turns that back into units of the model. */
export const PLANT_VERTEX = /* glsl */ `
vPlant = plant;
vAt = uv;
mat3 stand = mat3(instanceMatrix);
vec3 root = instanceMatrix[3].xyz;
vec3 place = stand * position;
vOwn = ownOf(root.xz);
float gust = 0.55 + 0.45 * sin(uTime * 0.37 - dot(root.xz, vec2(0.021, 0.017)));
float phase = vOwn * 6.28 + uTime * 0.9;
vec2 push = uWind * gust * plant.b * plant.b * (0.6 + 0.4 * sin(phase) + 0.25 * sin(phase * 2.3 + place.y * 0.4)) * 0.045 * min(place.y, 9.0);
float flutter = uTime * (3.0 + 2.0 * plant.g) + plant.g * 40.0 + dot(place, vec3(1.7, 0.9, 1.3));
vec3 shift = vec3(push.x, 0.0, push.y) + plant.a * plant.b * length(uWind) * gust * 0.035 * vec3(sin(flutter), sin(flutter * 1.31 + 1.0), cos(flutter * 0.87));
#ifdef SHADOW
// The simple model casts the shadow of the full one too. It is moved away from the sun, or it would shade the outer leaves.
shift -= uSun * 0.55 * plant.a;
#endif
place += shift;
vWorld = root + place;
transformed += (shift * stand) / dot(stand[0], stand[0]);
#ifdef NEAR_MODEL
vKeep = 1.0 - changeAt(${NEAR.toFixed(1)}, root.xz, vOwn);
vBent = 0.0;
#else
vKeep = changeAt(${NEAR.toFixed(1)}, root.xz, vOwn);
float gone = changeAt(${MIDDLE.toFixed(1)}, root.xz, vOwn);
#ifdef SHADOW
vKeep = 1.0;
#endif
if (gone > 0.0) vKeep = min(vKeep, 1.0 - gone);
vBent = vKeep < 1.0 && gone <= 0.0 ? 1.0 : 0.0;
#endif
`;
/** At the very end. Puts all that is not drawn outside of the picture. */
export const PLANT_VERTEX_END = 'if (vKeep <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);';

export const PLANT_FRAGMENT_HEAD = /* glsl */ `
varying vec4 vPlant;
varying vec2 vAt;
varying float vKeep;
varying float vOwn;
varying float vBent;
uniform sampler2D uLeaves;
float grain() { return fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); }
/** Two models that change places take different pixels. */
bool isLeftOut() {
  if (vKeep >= 1.0) return false;
  return vBent > 0.5 ? 1.0 - grain() > vKeep : grain() >= vKeep;
}
/** Smaller mipmaps are clearer, and without this a crown would lose its leaves with distance. */
float leafEdge(float alpha) {
  vec2 dx = dFdx(vAt) * 2048.0, dy = dFdy(vAt) * 2048.0;
  float level = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  alpha *= 1.0 + 0.24 * min(level, 5.0);
  return clamp((alpha - 0.45) / max(fwidth(alpha), 0.001) + 0.5, 0.0, 1.0);
}
`;

/** Light that shines through leaves, seen best against the sun. Takes the place of the direct light of three.js. */
export const LEAF_LIGHT = /* glsl */ `
float gLeaf = 1.0;
/** Light of the sky compared with that on a wall: it comes into a crown from all sides and from leaf to leaf. */
float gSky = 1.55;
/** 1 for leaves, 0 for grass, which shines like the ground under it. */
float gDull = 1.0;
uniform float uThrough;
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float behind = clamp(0.35 - 0.75 * dot(geometryNormal, directLight.direction), 0.0, 1.0);
  float against = pow(clamp(dot(geometryViewDir, -directLight.direction), 0.0, 1.0), 3.0);
  reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3(0.78, 1.15, 0.32) * (gLeaf * uThrough * behind * (0.4 + 1.5 * against) * RECIPROCAL_PI);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf
`;

/** Colours of leaves and bark. Needs `leaf`, a read of uLeaves. The result is what the pictures of far trees store too. */
export const PLANT_COLOR = /* glsl */ `
uniform vec3 uBark;
uniform float uPeels;
vec3 barkColor(vec3 p) {
  float rough = noise3(p * vec3(9.0, 2.2, 9.0)), patches = noise3(p * vec3(3.4, 1.8, 3.4) + 7.0);
  vec3 c = uBark * (0.62 + 0.75 * rough);
  vec3 peeled = mix(vec3(0.42, 0.40, 0.29), vec3(0.17, 0.18, 0.11), smoothstep(0.35, 0.65, noise3(p * vec3(2.3, 1.3, 2.3) + 21.0)));
  return mix(c, peeled * (0.85 + 0.3 * rough), uPeels * smoothstep(0.42, 0.56, patches));
}
`;

/** Turns the average look of a species into that of one tree. */
export const OWN_COLOR = /* glsl */ `
vec3 ownColor(vec3 c, float own) { return c * mix(vec3(0.82, 0.92, 0.86), vec3(1.14, 1.06, 0.92), own); }
`;

/** Photographs a model from one side, see `photograph` in farPlants.ts. */
export const PHOTO_VERTEX = /* glsl */ `
in vec3 position;
in vec3 normal;
in vec2 uv;
in vec4 plant;
uniform vec4 uBox;
uniform float uTurn;
uniform float uUnit;
out vec2 vAt;
out vec4 vPlant;
out vec3 vPlace;
out vec3 vNormal;
void main() {
  vec3 p = position * uUnit;
  vec3 eye = vec3(sin(uTurn), 0.0, cos(uTurn)), right = vec3(eye.z, 0.0, -eye.x);
  vAt = uv;
  vPlant = plant;
  vPlace = p;
  vNormal = normal;
  gl_Position = vec4(dot(p, right) / uBox.x, (p.y - uBox.y) / uBox.z * 2.0 - 1.0, -dot(p, eye) / 20.0, 1.0);
}`;
export const PHOTO_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uLeaves;
in vec2 vAt;
in vec4 vPlant;
in vec3 vPlace;
in vec3 vNormal;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${COMMON}
${PLANT_COLOR}
void main() {
  vec3 c;
  if (vPlant.a > 0.5) {
    vec4 leaf = texture(uLeaves, vAt);
    if (leaf.a < 0.4) discard;
    c = leaf.rgb * mix(0.8, 1.2, vPlant.g);
  } else c = barkColor(vPlace);
  oColor = vec4(sqrt(c * mix(0.5, 1.0, vPlant.r)), 1.0);
  vec3 n = normalize(vNormal);
  // The same lean of each card as in materials.ts.
  if (vPlant.a > 0.5) n = normalize(n + (vec3(fract(vPlant.g * 17.0), fract(vPlant.g * 29.0) * 0.6 + 0.2, fract(vPlant.g * 43.0)) - 0.5) * 0.7);
  oNormal = vec4(n * 0.5 + 0.5, vPlant.a);
}`;

/** Far trees: one upright rectangle that always looks at the camera. root: place and scale. look: yaw, row. */
export const FAR_VERTEX_HEAD = /* glsl */ `
attribute vec4 root;
attribute vec2 look;
uniform vec4 uBoxes[ROWS];
uniform bool uOnlyPhotos;
uniform vec3 uEye;
uniform vec3 uSun;
varying vec3 vWorld;
varying vec4 vViews;
varying float vBlend;
varying float vKeep;
varying float vOwn;
varying vec2 vTurn;
`;
export const FAR_VERTEX = /* glsl */ `
int row = int(look.y + 0.5);
vec4 box = uBoxes[row];
#ifdef SHADOW
vec2 way = normalize(uSun.xz + 1e-5);
#else
vec2 way = normalize(uEye.xz - root.xz);
#endif
vec3 right = vec3(way.y, 0.0, -way.x);
float side = position.x, up = position.y;
vWorld = root.xyz + (right * side * box.x + vec3(0.0, box.y + up * box.z, 0.0)) * root.w;
#ifdef SHADOW
vWorld -= vec3(uSun.x, 0.0, uSun.z) * box.x * root.w * 0.8;
#endif
transformed = vWorld;
vTurn = vec2(sin(look.x), cos(look.x));
float view = fract((atan(way.x, way.y) - look.x) / 6.2831853 + 2.0) * ${VIEWS}.0;
float first = floor(view);
vBlend = view - first;
// The photos lie side by side, one row for each model, from the bottom.
vec2 at = vec2(side * 0.5 + 0.5, (float(row) + up) / float(ROWS));
vViews = vec4((mod(first, ${VIEWS}.0) + at.x) / ${VIEWS}.0, at.y, (mod(first + 1.0, ${VIEWS}.0) + at.x) / ${VIEWS}.0, at.y);
vOwn = fract(sin(dot(floor(root.xz * 8.0), vec2(12.9898, 78.233))) * 43758.5453);
vKeep = uOnlyPhotos ? 1.0 : clamp((distance(root.xz, uEye.xz) - ${MIDDLE.toFixed(1)} - vOwn * ${SPREAD.toFixed(1)}) / ${BLEND.toFixed(1)}, 0.0, 1.0);
`;
export const FAR_FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uPhotos;
uniform sampler2D uNormals;
varying vec4 vViews;
varying float vBlend;
varying float vKeep;
varying float vOwn;
varying vec2 vTurn;
float grain() { return fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); }
bool isLeftOut() { return vKeep < 1.0 && 1.0 - grain() > vKeep; }
vec4 photo() { return mix(texture2D(uPhotos, vViews.xy), texture2D(uPhotos, vViews.zw), vBlend); }
float photoEdge(float alpha) { return clamp((alpha - 0.38) / max(fwidth(alpha), 0.001) + 0.5, 0.0, 1.0); }
`;
