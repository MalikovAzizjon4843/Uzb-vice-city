import { Object3D, PerspectiveCamera, ShaderChunk, Vector3 } from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { describe, expect, it } from 'vitest';
import { CitySunShadow, FAR_RADIUS, NEAR_RADIUS, ballOver, smoothShadowEdges } from '../src/world/sunShadow';

function setup(): { light: SunLight; shadow: CitySunShadow; camera: PerspectiveCamera } {
  const light = new SunLight();
  light.position.set(0.5, 0.6, 0.3).normalize();
  light.updateMatrixWorld();
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 3000);
  camera.position.set(100, 3, -50);
  camera.lookAt(120, 1, -80);
  camera.updateMatrixWorld();
  return { light, shadow: new CitySunShadow(), camera };
}

describe('sun shadow', () => {
  it('fits the view into a ball of constant size', () => {
    for (const slope of [0.5, 1, 1.2, 1.7]) {
      const { reach, center } = ballOver(NEAR_RADIUS, slope);
      expect(center).toBeLessThanOrEqual(NEAR_RADIUS + 1e-9);
      expect(Math.hypot(reach - center, reach * slope)).toBeLessThanOrEqual(NEAR_RADIUS + 1e-9);
    }
  });

  it('puts every visible point of a range into its own half of the texture', () => {
    const { light, shadow, camera } = setup();
    shadow.updateMatrices(light, camera);
    const slope = Math.hypot(1, 16 / 9) * Math.tan(Math.PI / 6);
    [NEAR_RADIUS, FAR_RADIUS].forEach((radius, i) => {
      const { reach } = ballOver(radius, slope);
      for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const depth of [0.1, reach / 2, reach]) {
        const p = new Vector3(x, y, 0.5).unproject(camera).sub(camera.position);
        p.multiplyScalar(depth / p.dot(camera.getWorldDirection(new Vector3()))).add(camera.position);
        p.applyMatrix4(shadow.getMatrix(i));
        expect(p.x).toBeGreaterThan(i / 2);
        expect(p.x).toBeLessThan((i + 1) / 2);
        expect(p.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(1);
        expect(p.z).toBeGreaterThan(0);
        expect(p.z).toBeLessThan(1);
      }
    });
  });

  it('keeps shadows on their texels while the camera moves and widens', () => {
    const { light, shadow, camera } = setup();
    const post = new Object3D().position.set(110, 0, -60);
    const texel = (i: number): Vector3 => post.clone().applyMatrix4(shadow.getMatrix(i)).multiply(new Vector3(4096, 2048, 1));
    shadow.updateMatrices(light, camera);
    const before = [texel(0), texel(1)];
    camera.position.x += 1.2345;
    camera.position.z -= 0.777;
    camera.fov = 71;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    shadow.updateMatrices(light, camera);
    before.forEach((old, i) => {
      const moved = texel(i).sub(old);
      expect(Math.abs(moved.x - Math.round(moved.x))).toBeLessThan(1e-3);
      expect(Math.abs(moved.y - Math.round(moved.y))).toBeLessThan(1e-3);
    });
  });

  it('replaces the shadow filter of three.js once', () => {
    smoothShadowEdges();
    const once = ShaderChunk.shadowmap_pars_fragment;
    expect(once).toContain('textureSize( shadowMap, 0 )');
    // The filter for point lights stays.
    expect(once).toContain('getPointShadow');
    smoothShadowEdges();
    expect(ShaderChunk.shadowmap_pars_fragment).toBe(once);
  });
});
