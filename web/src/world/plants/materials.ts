import type { BufferGeometry, IUniform, Material, Texture } from 'three';
import { DoubleSide, MeshDepthMaterial, MeshStandardMaterial, ShaderChunk, Vector2, Vector3 } from 'three';
import { COMMON, MIRROR } from '../materials';
import {
  FAR_FRAGMENT_HEAD, FAR_VERTEX, FAR_VERTEX_HEAD, LEAF_LIGHT, OWN_COLOR, PLANT_COLOR, PLANT_FRAGMENT_HEAD, PLANT_VERTEX, PLANT_VERTEX_END, PLANT_VERTEX_HEAD,
} from './shaders';
import type { Species } from './species';

/** Shared by everything that grows. */
export interface PlantUniforms {
  [name: string]: IUniform;
  readonly uEye: IUniform<Vector3>;
  readonly uSun: IUniform<Vector3>;
  /** Direction and strength, 1 is a fresh breeze. */
  readonly uWind: IUniform<Vector2>;
  readonly uTime: IUniform<number>;
  /** How much light shines through leaves. */
  readonly uThrough: IUniform<number>;
  /** Every plant is a photo, however close. */
  readonly uOnlyPhotos: IUniform<boolean>;
}

export function plantUniforms(world: Record<string, IUniform>, around: Texture): PlantUniforms {
  return {
    uNight: world['uNight']!, uSky: world['uSky']!, uWet: world['uWet']!, uSun: world['uSun']! as IUniform<Vector3>, uAround: { value: around },
    uEye: { value: new Vector3() }, uWind: { value: new Vector2(0.4, 0.2) }, uTime: { value: 0 }, uThrough: { value: 1 }, uOnlyPhotos: { value: false },
  };
}

export interface Parts {
  readonly key: string;
  readonly uniforms: Record<string, IUniform>;
  readonly defines?: Record<string, string | number>;
  readonly vertexHead: string;
  readonly vertex: string;
  readonly fragmentHead: string;
  /** Sets diffuseColor and may discard. */
  readonly fragment: string;
  /** Sets `normal`, in view space. */
  readonly normal: string;
  readonly depthFragment?: string;
}

/** A physical material with the light of the world materials, and light that shines through. */
export function litMaterial(p: Parts, coverage: boolean): Material {
  const m = new MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: DoubleSide, alphaToCoverage: coverage });
  m.defines = { ...m.defines, ...p.defines };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, p.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${p.vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${p.vertex}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${PLANT_VERTEX_END}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\n${COMMON}\n${p.fragmentHead}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}\n${MIRROR}`)
      .replace('#include <map_fragment>', p.fragment)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gSky;')
      .replace('#include <normal_fragment_maps>', p.normal)
      // The normals of leaves point out of the crown, not at the eye. At the edge of a crown that would make a mirror of them.
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = mix(1.0, 0.04, gDull);\nmaterial.roughness = mix(0.9, 0.75, gDull);')
      .replace('#include <lights_fragment_maps>', `${ShaderChunk.lights_fragment_maps}\nradiance = aroundLight(geometryViewDir, geometryNormal, material.roughness) * mix(1.0, 0.5, gDull);`);
  };
  m.customProgramCacheKey = () => `plant-${p.key}`;
  return m;
}

/** What draws the same thing into the shadow maps. */
export function shadowMaterial(p: Parts): Material {
  const m = new MeshDepthMaterial({ side: DoubleSide });
  m.defines = { ...p.defines, SHADOW: 1 };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, p.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${p.vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${p.vertex}`)
      .replace('#include <clipping_planes_vertex>', `#include <clipping_planes_vertex>\n${PLANT_VERTEX_END}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${p.fragmentHead}`)
      .replace('#include <map_fragment>', p.depthFragment ?? '');
  };
  m.customProgramCacheKey = () => `plant-shadow-${p.key}`;
  return m;
}

/** A plant in full, or its simpler model. */
export function plantParts(shared: PlantUniforms, leaves: Texture, species: Species, near: boolean): Parts {
  return {
    key: near ? 'near' : 'middle',
    uniforms: { ...shared, uLeaves: { value: leaves }, uBark: { value: new Vector3(...species.bark) }, uPeels: { value: species.peels } },
    ...(near && { defines: { NEAR_MODEL: 1 } }),
    vertexHead: PLANT_VERTEX_HEAD,
    vertex: PLANT_VERTEX,
    fragmentHead: `${PLANT_FRAGMENT_HEAD}${PLANT_COLOR}${OWN_COLOR}`,
    fragment: /* glsl */ `
if (isLeftOut()) discard;
if (vPlant.a > 0.5) {
  vec4 leaf = texture2D(uLeaves, vAt, -0.4);
  diffuseColor.a = leafEdge(leaf.a);
  if (diffuseColor.a <= 0.02) discard;
  diffuseColor.rgb = ownColor(leaf.rgb, vOwn) * mix(1.02, 1.5, vPlant.g);
} else {
  diffuseColor.rgb = barkColor(vWorld);
  gLeaf = 0.0;
}
diffuseColor.rgb *= mix(0.5, 1.0, vPlant.r) * (1.0 - 0.5 * uNight);`,
    // Both sides of a leaf have the light of the place in the crown. Cards differ a little, or the crown would be a balloon.
    normal: /* glsl */ `
normal = normalize(vNormal);
if (vPlant.a > 0.5) {
  vec2 lean = vec2(fract(vPlant.g * 17.0), fract(vPlant.g * 29.0)) - 0.5;
  normal = normalize(normal + (viewMatrix * vec4(lean.x, lean.y * 0.6, fract(vPlant.g * 43.0) - 0.5, 0.0)).xyz * 0.7);
}`,
    depthFragment: 'if (isLeftOut() || (vPlant.a > 0.5 && leafEdge(texture2D(uLeaves, vAt).a) < 0.5)) discard;',
  };
}

export function farParts(shared: PlantUniforms, own: Record<string, IUniform>, rows: number): Parts {
  return {
    key: 'far', uniforms: { ...shared, ...own }, defines: { ROWS: rows },
    vertexHead: FAR_VERTEX_HEAD, vertex: FAR_VERTEX,
    fragmentHead: `${FAR_FRAGMENT_HEAD}${OWN_COLOR}`,
    fragment: /* glsl */ `
if (isLeftOut()) discard;
vec4 seen = photo();
diffuseColor.a = photoEdge(seen.a);
if (diffuseColor.a <= 0.02) discard;
// The empty parts of a photo are black, and smaller mipmaps mix them in. The alpha says how much.
seen.rgb /= max(seen.a, 0.05);
vec4 turned = mix(texture2D(uNormals, vViews.xy), texture2D(uNormals, vViews.zw), vBlend) / max(seen.a, 0.05);
gLeaf = min(turned.a, 1.0);
diffuseColor.rgb = mix(seen.rgb * seen.rgb, ownColor(seen.rgb * seen.rgb, vOwn) * 1.1, gLeaf) * (1.0 - 0.5 * uNight);
// A flat picture has no leaves in front that keep the sun away.
gLeaf *= 0.3;`,
    normal: /* glsl */ `
vec3 out3 = turned.xyz * 2.0 - 1.0;
normal = normalize((viewMatrix * vec4(out3.x * vTurn.y + out3.z * vTurn.x, out3.y, out3.z * vTurn.y - out3.x * vTurn.x, 0.0)).xyz);`,
    depthFragment: 'if (isLeftOut() || photoEdge(photo().a) < 0.5) discard;',
  };
}

export type Geometries = ReadonlyMap<string, BufferGeometry>;
