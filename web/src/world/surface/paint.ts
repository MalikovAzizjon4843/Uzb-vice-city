import type { Texture, WebGLRenderer } from 'three';
import {
  DataTexture, GLSL3, LinearFilter, LinearMipmapLinearFilter, NoBlending, RawShaderMaterial, RedFormat, RepeatWrapping, WebGLArrayRenderTarget,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { hash01 } from '../build/polygon';

/**
 * Close-up surfaces of the Ultra level. The graphics card paints them when the level is chosen, so nothing has to be loaded.
 * Red and green are the slope, blue is the shade (half is neutral) and alpha the height.
 */
export const Grain = {
  /** Stones in tar. */
  Asphalt: 0,
  /** What the road does over a hand's width: lumps, hollows and places that lost their tar. */
  Uneven: 1,
  /** Cast slabs with small holes. */
  Paving: 2,
  Concrete: 3,
  Plaster: 4,
} as const;
export type Grain = (typeof Grain)[keyof typeof Grain];
/** Metres that one repeat covers. */
export const GRAIN_METRES = [1.7, 7.3, 1.9, 3.1, 2.3] as const;
const GRAIN_TEXELS = 1024;

/** Metres that one repeat of the cracks covers. */
export const CRACK_METRES = 11;
const CRACK_TEXELS = 2048;

const VERTEX = 'in vec3 position;\nin vec2 uv;\nout vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Noise that repeats after a whole number of cells. */
const TOOLS = /* glsl */ `
precision highp float;
in vec2 vUv;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash2(vec2 p) { return vec2(hash(p + 3.1), hash(p.yx + 71.7)); }
float noise(vec2 p, float cells, float seed) {
  p *= cells;
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define AT(x, y) hash(mod(i + vec2(x, y), cells) + seed * 17.3)
  return mix(mix(AT(0, 0), AT(1, 0), f.x), mix(AT(0, 1), AT(1, 1), f.x), f.y);
}
float hills(vec2 p, float cells, float seed) {
  return noise(p, cells, seed) * 0.5 + noise(p, cells * 2.0, seed + 1.0) * 0.27 + noise(p, cells * 4.0, seed + 2.0) * 0.15 + noise(p, cells * 8.0, seed + 3.0) * 0.08;
}
// Distance to the closest stone and to the border with its neighbour, in cells, and a number of its own.
vec3 stones(vec2 p, float cells, float seed) {
  p *= cells;
  vec2 i = floor(p), f = fract(p), mine = vec2(0.0), own = vec2(0.0);
  float best = 9.0, border = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), id = mod(i + g, cells) + seed * 13.7, r = g + 0.1 + 0.8 * hash2(id) - f;
    float d = dot(r, r);
    if (d < best) { best = d; mine = r; own = id; }
  }
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 g = vec2(x, y), id = mod(i + g, cells) + seed * 13.7, r = g + 0.1 + 0.8 * hash2(id) - f;
    if (dot(r - mine, r - mine) > 1e-4) border = min(border, dot(0.5 * (r + mine), normalize(r - mine)));
  }
  return vec3(sqrt(best), border, hash(own + 5.0));
}
`;

const GRAINS = /* glsl */ `${TOOLS}
uniform int uKind;
out vec4 result;
// Height and shade.
vec2 surface(vec2 p) {
  vec2 made = vec2(0.0);
  if (uKind == ${Grain.Asphalt}) {
    vec3 s = stones(p, 150.0, 1.0), small = stones(p, 290.0, 2.0);
    float big = smoothstep(0.0, 0.3, s.y) * (0.55 + 0.45 * s.z), little = smoothstep(0.0, 0.35, small.y) * (0.3 + 0.4 * small.z);
    float bare = smoothstep(0.35, 0.65, noise(p, 24.0, 3.0));
    float h = mix(little, max(big, little), bare);
    // Some stones are pale, and the tar between them is dark.
    made = vec2(h * 0.6 + 0.25 * noise(p, 40.0, 4.0), 0.30 + 0.24 * h + 0.22 * step(0.86, s.z) * big + 0.12 * (noise(p, 60.0, 5.0) - 0.5));
  } else if (uKind == ${Grain.Uneven}) {
    float wide = hills(p, 11.0, 1.0), lumps = hills(p, 46.0, 4.0);
    float worn = smoothstep(0.56, 0.72, hills(p + 0.05 * wide, 16.0, 9.0)) * smoothstep(0.35, 0.6, noise(p, 90.0, 2.0));
    made = vec2(wide * 0.75 + lumps * 0.4 - worn * 0.14, 0.5 + 0.30 * (wide - 0.5) + 0.34 * (lumps - 0.5) + worn * 0.10);
  } else if (uKind == ${Grain.Paving}) {
    float soft = hills(p, 9.0, 1.0), sand = noise(p, 300.0, 2.0);
    vec3 s = stones(p, 70.0, 3.0);
    float hole = smoothstep(0.24, 0.1, s.x) * step(0.72, s.z);
    made = vec2(0.5 + soft * 0.35 + sand * 0.18 - hole * 0.6, 0.5 + 0.35 * (soft - 0.5) + 0.22 * (sand - 0.5) - hole * 0.22);
  } else if (uKind == ${Grain.Concrete}) {
    float soft = hills(p, 6.0, 1.0), sand = noise(p, 260.0, 2.0), stain = hills(p, 4.0, 7.0);
    vec3 s = stones(p, 44.0, 3.0);
    float hole = smoothstep(0.17, 0.06, s.x) * step(0.66, s.z);
    vec3 net = stones(p + 0.03 * hills(p, 12.0, 5.0), 5.0, 6.0);
    float hair = smoothstep(0.012, 0.002, net.y) * smoothstep(0.5, 0.62, noise(p, 7.0, 8.0));
    made = vec2(0.5 + soft * 0.4 + sand * 0.12 - hole * 0.7 - hair * 0.5, 0.5 + 0.4 * (stain - 0.5) + 0.2 * (soft - 0.5) + 0.14 * (sand - 0.5) - hole * 0.25 - hair * 0.2);
  } else {
    // Plaster: put on by hand and washed by rain.
    float strokes = hills(p, 14.0, 1.0), grit = noise(p, 220.0, 2.0) * 0.6 + noise(p, 420.0, 3.0) * 0.4, stain = hills(p, 4.0, 5.0);
    made = vec2(strokes * 0.8 + grit * 0.4, 0.5 + 0.3 * (stain - 0.5) + 0.16 * (strokes - 0.5) + 0.26 * (grit - 0.5));
  }
  return made;
}
void main() {
  const float one = 1.0 / ${GRAIN_TEXELS}.0;
  vec2 c = surface(vUv);
  float right = surface(vUv + vec2(one, 0.0)).x, down = surface(vUv + vec2(0.0, one)).x;
  // Uneven has wide forms, so a texel of it climbs less.
  float steep = uKind == ${Grain.Uneven} ? 7.0 : 1.5;
  result = vec4(clamp(0.5 + 0.5 * steep * vec2(c.x - right, c.x - down), 0.0, 1.0), c.y, c.x);
}`;

/** How deep a crack is, 0..1. Few long ones with thin branches. The road shader decides where any of them show. */
const CRACKS = /* glsl */ `${TOOLS}
out vec4 result;
void main() {
  vec2 p = vUv + 0.018 * (vec2(hills(vUv, 9.0, 1.0), hills(vUv, 9.0, 5.0)) - 0.5) + 0.004 * (vec2(noise(vUv, 90.0, 2.0), noise(vUv, 90.0, 3.0)) - 0.5);
  float wide = 0.5 + noise(vUv, 40.0, 7.0);
  // Cells of nearly three metres and of one. A cell is 1 wide here.
  float big = stones(p, 4.0, 1.0).y * ${(CRACK_METRES / 4).toFixed(3)}, small = stones(p, 13.0, 2.0).y * ${(CRACK_METRES / 13).toFixed(3)};
  float main1 = 1.0 - smoothstep(0.003, 0.013 * wide, big);
  float branch = (1.0 - smoothstep(0.001, 0.007 * wide, small)) * smoothstep(0.42, 0.16, big) * smoothstep(0.52, 0.66, noise(vUv, 17.0, 9.0));
  result = vec4(max(main1, 0.7 * branch), 0.0, 0.0, 1.0);
}`;

export const SOFT_TEXELS = 256;

export interface SurfacePaint {
  readonly grain: Texture;
  readonly cracks: Texture;
  /** One random number in each texel. */
  readonly soft: Texture;
  dispose(): void;
}

export function paintSurfaces(renderer: WebGLRenderer): SurfacePaint {
  const look = {
    depthBuffer: false, wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8,
  } as const;
  const layers = GRAIN_METRES.length;
  const grain = new WebGLArrayRenderTarget(GRAIN_TEXELS, GRAIN_TEXELS, layers, look);
  const cracks = new WebGLRenderTarget(CRACK_TEXELS, CRACK_TEXELS, { ...look, format: RedFormat });
  const make = (fragmentShader: string): RawShaderMaterial => new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader, uniforms: { uKind: { value: 0 } }, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false,
  });
  const grains = make(GRAINS), lines = make(CRACKS), quad = new FullScreenQuad(grains);
  const before = renderer.getRenderTarget();
  for (let kind = 0; kind < layers; kind++) {
    grains.uniforms['uKind']!.value = kind;
    // The smaller levels are made once, from all layers.
    grain.texture.mipmapsAutoUpdate = kind === layers - 1;
    renderer.setRenderTarget(grain, kind);
    quad.render(renderer);
  }
  quad.material = lines;
  renderer.setRenderTarget(cracks);
  quad.render(renderer);
  renderer.setRenderTarget(before);
  for (const d of [grains, lines, quad]) d.dispose();
  const soft = new DataTexture(Uint8Array.from({ length: SOFT_TEXELS ** 2 }, (_, i) => hash01(i, 77) * 256), SOFT_TEXELS, SOFT_TEXELS, RedFormat);
  soft.wrapS = soft.wrapT = RepeatWrapping;
  soft.magFilter = soft.minFilter = LinearFilter;
  soft.needsUpdate = true;
  return {
    grain: grain.texture, cracks: cracks.texture, soft,
    dispose() {
      grain.dispose();
      cracks.dispose();
      soft.dispose();
    },
  };
}
