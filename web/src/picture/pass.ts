import type { IUniform } from 'three';
import { GLSL3, NoBlending, RawShaderMaterial } from 'three';
import { FULL } from './shaders';

/** A material that fills a whole picture. */
export function pass(fragmentShader: string, uniforms: Record<string, IUniform>): RawShaderMaterial {
  return new RawShaderMaterial({
    glslVersion: GLSL3, uniforms, fragmentShader, vertexShader: `in vec3 position;\nin vec2 uv;\n${FULL}`,
    depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false,
  });
}
