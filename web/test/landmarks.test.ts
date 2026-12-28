import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { BlockData, LandmarkConfig, Rapier } from '../src/contracts';
import { blockOrigin, createProjection, decodeBlock, parseCityConfig, parseLandmarks } from '../src/contracts';
import { createPhysicsWorld, loadRapier } from '../src/core/physics';
import { buildBlock, isReplaced } from '../src/world/build/buildBlock';
import type { MeshData } from '../src/world/build/payload';
import { centroid, isInside } from '../src/world/build/polygon';
import { FAR_TRIANGLES, NEAR_TRIANGLES, buildLandmark, replacedBy } from '../src/world/landmarks/buildLandmark';
import { LAYER_COUNT } from '../src/world/landmarks/layers';
import { archAt } from '../src/world/landmarks/sculptor';
import { TILE, paintTiles } from '../src/world/landmarks/tileAtlas';

const root = fileURLToPath(new URL('../../', import.meta.url));
const json = (path: string): unknown => JSON.parse(readFileSync(`${root}${path}`, 'utf8'));

const cities = readdirSync(`${root}cities`)
  .filter((f) => existsSync(`${root}cities/${f}/landmarks.json`))
  .map((id) => {
    const city = parseCityConfig(json(`cities/${id}.json`));
    const dir = `${root}web/public/cities/${id}/blocks`;
    const blocks = readdirSync(dir).map((f) => decodeBlock(new Uint8Array(readFileSync(`${dir}/${f}`))));
    return { id, city, projection: createProjection(city.center), landmarks: parseLandmarks(json(`cities/${id}/landmarks.json`)), blocks };
  });

const inWorld = (block: BlockData): BlockData['buildings'] => {
  const { x, z } = blockOrigin(block);
  return block.buildings.map((b) => ({ ...b, rings: b.rings.map((r) => r.map((v, i) => v + (i % 2 === 0 ? x : z))) }));
};

function wrongSides({ position: p, normal: n, index }: MeshData): number {
  let wrong = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
    const u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!), v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!);
    const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const at = index[i]! * 4;
    if (cross[0]! * n[at]! + cross[1]! * n[at + 1]! + cross[2]! * n[at + 2]! < -1e-2) wrong++;
  }
  return wrong;
}

describe.each(cities)('landmarks of $id', ({ city, projection, landmarks, blocks }) => {
  it.each(landmarks.map((l) => [l.id, l] as const))('%s keeps to its triangles, faces outwards and has sound numbers', (_, landmark) => {
    const { near, far } = buildLandmark(landmark, projection);
    expect(near.index.length / 3).toBeLessThanOrEqual(NEAR_TRIANGLES);
    expect(far.index.length / 3).toBeLessThanOrEqual(FAR_TRIANGLES);
    for (const mesh of [near, far]) {
      expect(wrongSides(mesh)).toBe(0);
      expect(mesh.position.every(Number.isFinite)).toBe(true);
      expect(mesh.detail!.every(Number.isFinite)).toBe(true);
    }
    // Both levels show the same building.
    for (const i of [0, 1, 2]) expect(Math.abs(near.bounds[i]! - far.bounds[i]!)).toBeLessThan(4);
  });

  it('takes the place of real buildings, and of nothing else that is higher than a hut', () => {
    const outlines = replacedBy(landmarks, projection);
    const all = blocks.flatMap(inWorld);
    for (const ring of outlines) expect(all.some((b) => isReplaced(b, [ring]))).toBe(true);
    // A building whose centre is outside must not reach far into a landmark.
    for (const b of all) {
      if (isReplaced(b, outlines)) continue;
      const { x, z } = centroid(b.rings[0]!);
      expect(outlines.some((ring) => isInside(ring, x, z))).toBe(false);
    }
  });

  it('leaves out the walls and the colliders of what it replaces', () => {
    const outlines = replacedBy(landmarks, projection);
    for (const block of blocks) {
      const kept = inWorld(block).filter((b) => !isReplaced(b, outlines)).length;
      if (kept === block.buildings.length) continue;
      const triangles = (o: ReturnType<typeof buildBlock>): number => o.colliders.reduce((sum, c) => sum + c.indices.length, 0);
      expect(triangles(buildBlock(block, outlines))).toBeLessThan(triangles(buildBlock(block)));
    }
  });

  it('stands where nobody starts', () => {
    const manifest = json(`web/public/cities/${city.id}/manifest.json`) as { spawns: { x: number; z: number }[] };
    for (const { x, z } of manifest.spawns) for (const ring of replacedBy(landmarks, projection)) expect(isInside(ring, x, z)).toBe(false);
  });
});

describe('landmark colliders', () => {
  let rapier: Rapier;
  beforeAll(async () => void (rapier = await loadRapier()));

  it('stop a car at a wall but let it into the niche of a portal', () => {
    const landmark: LandmarkConfig = {
      id: 'x', name: 'x', icon: 'dome', lat: 0, lon: 0, parts: [{ model: 'sherdor', lat: 0, lon: 0, heading: 0, replaces: [] }],
    };
    const { collider } = buildLandmark(landmark, createProjection({ lat: 0, lon: 0 }));
    const physics = createPhysicsWorld(rapier, { minX: -512, minZ: -512, maxX: 512, maxZ: 512 });
    physics.createCollider(rapier.ColliderDesc.trimesh(collider.vertices, collider.indices));
    physics.step();
    const reach = (x: number, y: number): number => physics.castRay(new rapier.Ray({ x, y, z: -50 }, { x: 0, y: 0, z: 1 }), 200, true)!.timeOfImpact - 50;
    expect(reach(20, 1)).toBeCloseTo(0, 1);
    expect(reach(11, 1)).toBeCloseTo(-3.1, 1);
    expect(reach(0, 1)).toBeCloseTo(-3.1 + 7.6, 1);
    // Above the arch there is wall again.
    expect(reach(0, 28)).toBeCloseTo(-3.1, 1);
    physics.free();
  });
});

describe('landmark parts', () => {
  it('names the wrong field of a file', () => {
    const good = { id: 'a', name: 'A', icon: 'dome', lat: 1, lon: 2, parts: [{ model: 'sherdor', lat: 1, lon: 2, heading: 10, replaces: [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }] }] };
    expect(parseLandmarks([good])).toHaveLength(1);
    expect(() => parseLandmarks([{ ...good, icon: 'x' }])).toThrow('landmarks[0].icon');
    expect(() => parseLandmarks([{ ...good, parts: [{ ...good.parts[0], heading: 400 }] }])).toThrow('landmarks[0].parts[0].heading');
    expect(() => parseLandmarks([good, good])).toThrow('repeated id');
  });

  it('refuses a model that does not exist', () => {
    const landmark: LandmarkConfig = { id: 'x', name: 'x', icon: 'dome', lat: 0, lon: 0, parts: [{ model: 'none', lat: 0, lon: 0, heading: 0, replaces: [] }] };
    expect(() => buildLandmark(landmark, createProjection({ lat: 0, lon: 0 }))).toThrow('"none"');
  });

  it('has pointed arches that rise from the feet to the tip', () => {
    expect([archAt(1), archAt(0)]).toEqual([0, 1]);
    expect(archAt(0.5)).toBeGreaterThan(archAt(0.6));
    // Pointed: the tip is a corner, not a curve.
    expect(archAt(0) - archAt(0.01)).toBeGreaterThan(0.001);
  });

  it('paints every layer that is asked for, and no other', () => {
    const tiles = paintTiles(new Set(Array.from({ length: LAYER_COUNT }, (_, i) => i).filter((i) => i !== 3)));
    const size = TILE * TILE * 4;
    for (let layer = 0; layer < LAYER_COUNT; layer++) {
      const some = tiles.subarray(layer * size, (layer + 1) * size).some((v) => v > 0);
      expect(some, `layer ${layer}`).toBe(layer !== 3);
    }
  });
});
