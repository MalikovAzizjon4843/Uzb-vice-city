import type { WebGLRenderer } from 'three';
import {
  Color, DoubleSide, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, RawShaderMaterial, Scene, Vector3, Vector4, WebGLRenderTarget,
} from 'three';
import type { PlantAssets } from './assets';
import { UNIT } from './assets';
import { PHOTO_FRAGMENT, PHOTO_VERTEX, VIEWS } from './shaders';
import type { Species } from './species';

/** Pixels of one photo. */
const WIDTH = 128;
const HEIGHT = 160;

export interface Photos {
  readonly target: WebGLRenderTarget;
  /** Half width, lowest point and height of each model, metres. */
  readonly boxes: readonly Vector4[];
  readonly rows: ReadonlyMap<string, number>;
}

/**
 * Photographs every model from all sides: colour and normals. Done on the graphics card when the level is chosen, so a far tree
 * has exactly the colours of a close one and nothing more has to be loaded.
 */
export function photograph(renderer: WebGLRenderer, assets: PlantAssets, species: readonly Species[]): Photos {
  const all = [...new Map(species.flatMap((s) => s.models.map((name) => [name, s] as const)))];
  const target = new WebGLRenderTarget(WIDTH * VIEWS, HEIGHT * all.length, {
    count: 2, samples: 4, generateMipmaps: true, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter,
  });
  const material = new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: PHOTO_VERTEX, fragmentShader: PHOTO_FRAGMENT, side: DoubleSide, blending: NoBlending, toneMapped: false,
    uniforms: {
      uLeaves: { value: assets.leaves }, uBox: { value: new Vector4() }, uTurn: { value: 0 }, uUnit: { value: UNIT }, uBark: { value: new Vector3() }, uPeels: { value: 0 },
      uNight: { value: 0 }, uSky: { value: new Color() }, uWet: { value: 0 },
    },
  });
  const scene = new Scene(), camera = new OrthographicCamera(), boxes: Vector4[] = [];
  const before = { target: renderer.getRenderTarget(), autoClear: renderer.autoClear, color: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha() };
  renderer.setRenderTarget(target);
  renderer.setClearColor(0, 0);
  renderer.clear();
  renderer.autoClear = false;
  const mesh = new Mesh(undefined, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  all.forEach(([name, own], row) => {
    const geometry = assets.geometries.get(`${name}_near`)!;
    const p = geometry.getAttribute('position');
    let reach = 0, top = 0, low = 0;
    for (let i = 0; i < p.count; i++) {
      reach = Math.max(reach, Math.hypot(p.getX(i), p.getZ(i)));
      top = Math.max(top, p.getY(i));
      low = Math.min(low, p.getY(i));
    }
    // A free edge, so that neighbours do not show in the mipmaps.
    const height = (top - low) * UNIT * 1.06;
    const box = new Vector4(reach * UNIT * 1.06, low * UNIT - height * 0.03, height, 0);
    boxes.push(box);
    mesh.geometry = geometry;
    const u = material.uniforms;
    (u['uBox']!.value as Vector4).copy(box);
    (u['uBark']!.value as Vector3).set(...own.bark);
    u['uPeels']!.value = own.peels;
    for (let view = 0; view < VIEWS; view++) {
      u['uTurn']!.value = (view / VIEWS) * 2 * Math.PI;
      target.viewport.set(view * WIDTH, row * HEIGHT, WIDTH, HEIGHT);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    }
  });
  target.viewport.set(0, 0, target.width, target.height);
  renderer.setRenderTarget(before.target);
  renderer.autoClear = before.autoClear;
  renderer.setClearColor(before.color, before.alpha);
  material.dispose();
  return { target, boxes, rows: new Map(all.map(([name], row) => [name, row])) };
}
