import type { CubeTexture, Texture } from 'three';
import { Color, DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, ShaderChunk } from 'three';
import { Part } from './parts';
import { PLATE_INK, createPlateAtlas } from './plateAtlas';

/** Mirror image of the surroundings for shiny skin, see world/reflections.ts. */
export type Reflections = Texture | CubeTexture;

/** Texture level that a fully rough surface reads. The picture has 128 texels on a side, so 8 levels. */
const ROUGH_LEVEL = 6;

/**
 * The picture takes the place of the plain sky and ground that three.js mirrors for a hemisphere light. Diffuse light is the
 * same as for everything else in the world.
 */
const REFLECT = /* glsl */ `
#ifdef RE_IndirectSpecular
  radiance = carReflection( geometryViewDir, geometryNormal, material.roughness );
  #ifdef USE_CLEARCOAT
    clearcoatRadiance = carReflection( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
  #endif
#endif`;
const REFLECTION = /* glsl */ `
uniform samplerCube uReflections;
vec3 carReflection( vec3 view, vec3 normal, float rough ) {
  vec3 away = reflect( -view, normal );
  vec3 world = normalize( ( vec4( away, 0.0 ) * viewMatrix ).xyz );
  return textureLod( uReflections, world, sqrt( rough ) * ${ROUGH_LEVEL.toFixed(1)} - 0.4 ).rgb;
}`;

export interface CarMaterialOptions {
  readonly reflections: Reflections;
  /** Lacquer over the paint: a second, sharp reflection. For the player's car and other racers. */
  readonly lacquer?: boolean;
  /**
   * Many cars in one mesh. Paint comes from the colour of the instance. The attribute `state` holds brake, left, right and
   * the turn of the wheels, `uNight` whether lights are on. Wheels need the attribute `hub`: height and place of the axle.
   * On plates `hub` is the place on the plate, 0..1, and `plate` is the number of the car (plate.ts).
   */
  readonly fleet?: boolean;
}

export interface CarMaterial {
  readonly material: MeshStandardMaterial;
  readonly paint: Color;
  /** Brightness for each Part. */
  readonly lamps: number[];
  readonly night: { value: number };
}

export function createCarMaterial({ reflections, lacquer = false, fleet = false }: CarMaterialOptions): CarMaterial {
  const paint = new Color();
  const lamps = Object.keys(Part).map(() => 0);
  const night = { value: 0 };
  const plates = fleet ? createPlateAtlas() : null;
  // The body is a thin skin with an open bottom, so both of its sides stop the light.
  const base = { vertexColors: true, roughness: 1, metalness: 1, shadowSide: DoubleSide };
  const material = lacquer ? new MeshPhysicalMaterial({ ...base, clearcoat: 1, clearcoatRoughness: 0.04, specularIntensity: 0.15 }) : new MeshStandardMaterial(base);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uReflections: { value: reflections }, uPaint: { value: paint }, uLamps: { value: lamps }, uNight: night });
    if (plates) shader.uniforms['uPlateAtlas'] = { value: plates };
    const inputs = fleet
      ? 'attribute vec4 state;\nattribute vec2 hub;\nattribute float plate;\nflat varying float vPlate;\nvarying vec2 vPlateAt;\nuniform float uNight;'
      : `uniform vec3 uPaint;\nuniform float uLamps[ ${lamps.length} ];`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 finish;\nvarying vec4 vFinish;\n${inputs}`)
      .replace(
        '#include <color_vertex>',
        /* glsl */ `
        bool isPaint = finish.z > 0.5 && finish.z < 1.5;
        vColor = vec4( isPaint ? ${fleet ? 'instanceColor.rgb' : 'uPaint'} : color.rgb, 1.0 );
        ${fleet ? FLEET_GLOW : 'float glow = uLamps[ int( finish.z + 0.5 ) ];'}
        vFinish = vec4( finish.xy, glow, isPaint ? 1.0 : 0.0 );`,
      );
    // A centimetre or two towards the eye for each layer on the skin.
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\ngl_Position.z -= 0.02 * fract( finish.z ) / gl_Position.w;',
    );
    if (fleet) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${WHEEL_TURN}\nif ( isWheel ) objectNormal.yz = turn * objectNormal.yz;`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nif ( isWheel ) transformed.yz = hub + turn * ( transformed.yz - hub );\nvPlateAt = hub;\nvPlate = finish.z > 8.5 ? plate : -1.0;');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vFinish;${fleet ? `\nflat varying float vPlate;\nvarying vec2 vPlateAt;\n${PLATE_INK}` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${fleet ? '\nfloat ink = plateInk( vPlateAt, max( vPlate, 0.0 ) );\nif ( vPlate > -0.5 ) diffuseColor.rgb *= 1.0 - 0.97 * ink;' : ''}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${REFLECTION}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * vFinish.z;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>${lacquer ? '\nmaterial.clearcoat *= vFinish.w;' : ''}`)
      .replace('#include <lights_fragment_maps>', `${ShaderChunk.lights_fragment_maps}\n${REFLECT}`);
  };
  if (plates) material.addEventListener('dispose', () => plates.dispose());
  material.customProgramCacheKey = () => `car ${lacquer} ${fleet}`;
  return { material, paint, lamps, night };
}

/** Numbers as in Part. */
const FLEET_GLOW = /* glsl */ `
float glow = 0.0;
if ( finish.z > 1.5 && finish.z < 7.5 ) {
  glow = finish.z < 2.5 ? uNight * 2.2
    : finish.z < 3.5 ? max( uNight * 0.9, state.x * 3.0 )
    : finish.z < 4.5 ? state.x * 4.0
    : finish.z < 5.5 ? 0.0
    : finish.z < 6.5 ? state.y * 2.6 : state.z * 2.6;
}`;
const WHEEL_TURN = /* glsl */ `
bool isWheel = finish.z > 7.5 && finish.z < 8.5;
mat2 turn = mat2( cos( state.w ), -sin( state.w ), sin( state.w ), cos( state.w ) );`;

/** Clear windows: tinted, with the sky on them. */
export function createGlassMaterial(reflections: Reflections): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color: 0x0d161c, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uReflections'] = { value: reflections };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${REFLECTION}`)
      .replace('#include <lights_fragment_maps>', `${ShaderChunk.lights_fragment_maps}\n${REFLECT}`)
      // What is reflected hides what is behind the glass.
      .replace(
        '#include <opaque_fragment>',
        'diffuseColor.a = clamp( diffuseColor.a + 1.4 * max( totalSpecular.r, max( totalSpecular.g, totalSpecular.b ) ), 0.0, 1.0 );\n#include <opaque_fragment>',
      );
  };
  material.customProgramCacheKey = () => 'car-glass';
  return material;
}
