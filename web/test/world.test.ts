import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { BlockData, Building, Road } from '../src/contracts';
import {
  AreaKind, BLOCK_SIZE, BuildingKind, HeightSource, NO_NODE, PointKind, RoadClass, RoofShape, Surface, decodeBlock,
  orientRing, signedArea,
} from '../src/contracts';
import type { Rapier } from '../src/contracts';
import { createPhysicsWorld, loadRapier } from '../src/core/physics';
import { addColliders } from '../src/world/blockColliders';
import { BlockStreamer, LOAD_DISTANCE, UNLOAD_DISTANCE } from '../src/world/blockStreamer';
import { buildBlock } from '../src/world/build/buildBlock';
import { Marking } from '../src/world/build/ground';
import type { MeshData } from '../src/world/build/payload';
import { PropKind, SURFACE_SIZE, transferables } from '../src/world/build/payload';
import { rasterize, simplifyRing, triangulate } from '../src/world/build/polygon';
import { moveOffRoads } from '../src/world/build/props';
import { daylightAt, wrapHours } from '../src/world/daylight';
import { RoadIndex } from '../src/world/roadIndex';

const rect = (x0: number, z0: number, x1: number, z1: number): number[] =>
  orientRing([x0, z0, x1, z0, x1, z1, x0, z1], 'outer');

const building = (over: Partial<Building> = {}): Building => ({
  seed: 7, kind: BuildingKind.House, roof: RoofShape.Flat, heightSource: HeightSource.Tag,
  height: 12, minHeight: 0, name: '', rings: [rect(100, 100, 130, 120)], ...over,
});
const road = (points: number[], over: Partial<Road> = {}): Road => ({
  class: RoadClass.Secondary, oneway: false, bridge: false, tunnel: false, roundabout: false, unpaved: false,
  lanes: 4, layer: 0, width: 12, speedLimit: 60, name: '', startNode: NO_NODE, endNode: NO_NODE, points, ...over,
});
const block = (over: Partial<BlockData>): BlockData => ({
  bx: 0, bz: 0, buildings: [], roads: [], areas: [], points: [], ...over,
});

/** Every triangle must face the way its normals point, or it would be culled. */
function expectConsistentWinding(mesh: MeshData): void {
  const { position: p, normal: n, index } = mesh;
  let wrong = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
    const u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!), v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!);
    const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const at = index[i]! * 4;
    if (cross[0]! * n[at]! + cross[1]! * n[at + 1]! + cross[2]! * n[at + 2]! < -1e-3) wrong++;
  }
  expect(wrong).toBe(0);
}

function covers({ position: p, index }: MeshData, x: number, z: number): boolean {
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
    const side = (u: number, v: number): number =>
      (p[v]! - p[u]!) * (z - p[u + 2]!) - (p[v + 2]! - p[u + 2]!) * (x - p[u]!);
    if (side(a, b) <= 1e-3 && side(b, c) <= 1e-3 && side(c, a) <= 1e-3) return true;
  }
  return false;
}

describe('polygons', () => {
  it('triangulates around holes, facing up', () => {
    const rings = [rect(0, 0, 10, 10), orientRing(rect(2, 2, 8, 8), 'hole')];
    const { points, triangles } = triangulate(rings);
    let area = 0;
    for (let i = 0; i < triangles.length; i += 3) {
      const part = signedArea(triangles.slice(i, i + 3).flatMap((t) => [points[t * 2]!, points[t * 2 + 1]!]));
      expect(part).toBeLessThanOrEqual(0);
      area -= part;
    }
    expect(area).toBeCloseTo(100 - 36);
  });

  it('rasterizes with holes and clips to the grid', () => {
    let count = 0;
    rasterize([rect(-5, 0, 10, 10), orientRing(rect(2, 2, 4, 4), 'hole')], 512, () => count++);
    expect(count).toBe(100 - 4);
  });

  it('simplifies small steps but keeps the shape', () => {
    expect(simplifyRing([0, 0, 0, 10, 5, 10.2, 10, 10, 10, 0], 0.5)).toHaveLength(8);
    expect(simplifyRing([0, 0, 0, 10, 10, 10, 10, 0], 0.5)).toHaveLength(8);
  });
});

describe('block building', () => {
  it.each(Object.entries(RoofShape))('reaches the stored height with a %s roof', (_name, roof) => {
    const { cells } = buildBlock(block({ buildings: [building({ roof })] }));
    for (const mesh of [cells[0]!.near!, cells[0]!.far!]) {
      expectConsistentWinding(mesh);
      expect(mesh.bounds[1] * 2).toBeCloseTo(12);
      expect(Math.max(...mesh.position.filter((_, i) => i % 3 === 1))).toBeCloseTo(12);
    }
  });

  it('drops only small buildings from the far mesh', () => {
    const shed = building({ height: 3, rings: [rect(10, 10, 14, 14)] });
    const { cells } = buildBlock(block({ buildings: [shed] }));
    expect(cells[0]!.near).not.toBeNull();
    expect(cells[0]!.far).toBeNull();
  });

  it.each([
    ['a hairpin of short segments', [100, 100, 130, 100, 131.5, 100.6, 132.4, 101.8, 132.5, 103.2, 131.6, 104.4, 130, 105, 100, 105]],
    ['a zigzag', [100, 100, 101, 101, 102, 100, 103, 101.5, 104, 100, 140, 100]],
    ['a turn right back', [100, 100, 130, 100, 101, 100]],
    ['short segments at the block border', [440, 300, 508, 301, 509.5, 302.5, 510.2, 304, 512, 304.4]],
    ['a right angle', [100, 100, 160, 100, 160, 160]],
  ])('does not fold the road over itself in %s', (_name, points) => {
    for (const width of [3, 12, 24]) {
      const { ground, asphalt } = buildBlock(block({ roads: [road(points, { width })] }));
      expectConsistentWinding(ground!);
      expectConsistentWinding(asphalt!);
      // No gaps either: the middle of the road and points near both edges are covered at every bend.
      for (let i = 2; i + 2 < points.length; i += 2) {
        for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const reach = width * 0.4;
          expect(covers(asphalt!, points[i]! + dx * reach, points[i + 1]! + dz * reach)).toBe(true);
        }
      }
    }
  });

  it('stops markings at an equal junction and runs them through a yard entrance', () => {
    const markedLength = (roads: Road[]): number => {
      const { asphalt } = buildBlock(block({ roads }));
      const d = asphalt!.detail!;
      let length = 0;
      // Every segment is a quad of four vertices with the same code.
      for (let i = 0; i + 15 < d.length; i += 4) {
        if (Math.floor(d[i + 3]! / 16) !== Marking.TwoWay || d[i]! <= 0 || d[i + 4]! <= 0) continue;
        length += Math.abs(d[i + 5]! - d[i + 1]!);
      }
      return length;
    };
    const main = [road([100, 200, 200, 200], { endNode: 1 }), road([200, 200, 300, 200], { startNode: 1 })];
    const side = (over: Partial<Road>): Road => road([200, 200, 200, 300], { startNode: 1, ...over });
    expect(markedLength(main)).toBeCloseTo(200);
    expect(markedLength([...main, side({ class: RoadClass.Service, lanes: 1 })])).toBeCloseTo(200);
    // Each of the three arms has 100 m and loses half the other road (6 m) and 1.5 m.
    expect(markedLength([...main, side({})])).toBeCloseTo(300 - 3 * 7.5);
  });

  it('knows the surface under a point', () => {
    const { surface } = buildBlock(
      block({
        roads: [road([0, 256, 512, 256]), road([400, 0, 400, 200], { unpaved: true })],
        areas: [
          { kind: AreaKind.Water, name: '', rings: [rect(40, 40, 60, 60)] },
          { kind: AreaKind.Park, name: '', rings: [rect(10, 10, 100, 100)] },
        ],
      }),
    );
    const at = (x: number, z: number): number => surface[z * SURFACE_SIZE + x]!;
    expect(at(50, 50)).toBe(Surface.Water);
    expect(at(20, 20)).toBe(Surface.Grass);
    expect(at(300, 256)).toBe(Surface.Asphalt);
    expect(at(400, 100)).toBe(Surface.Unpaved);
    expect(at(300, 300)).toBe(Surface.Ground);
  });

  it('never leaves a street object on the carriageway', () => {
    const roads = [road([0, 200, 512, 200]), road([200, 0, 200, 512])];
    const { props } = buildBlock(
      block({ roads, points: [{ kind: PointKind.StreetLamp, x: 200, z: 200, heading: 0, node: 1 }] }),
    );
    expect(props[0]!.kind).toBe(PropKind.StreetLamp);
    const [x, z] = props[0]!.items;
    expect(Math.abs(x! - 200)).toBeGreaterThan(6.9);
    expect(Math.abs(z! - 200)).toBeGreaterThan(6.9);
    expect(moveOffRoads(roads, 50, 50)).toEqual({ x: 50, z: 50 });
  });

  it('plants no tree on a road, in water or in a building', () => {
    const { cells, surface } = buildBlock(
      block({
        roads: [road([0, 100, 512, 100])],
        areas: [
          { kind: AreaKind.Forest, name: '', rings: [rect(0, 0, 250, 250)] },
          { kind: AreaKind.Water, name: '', rings: [rect(150, 150, 200, 200)] },
        ],
        buildings: [building({ rings: [rect(20, 20, 70, 70)] })],
      }),
    );
    const trees = [...cells[0]!.trees!.items];
    expect(trees.length / 4).toBeGreaterThan(100);
    for (let i = 0; i < trees.length; i += 4) {
      const x = trees[i]!, z = trees[i + 1]!;
      expect(surface[Math.floor(z) * SURFACE_SIZE + Math.floor(x)]).toBe(Surface.Grass);
      expect(x > 20 && x < 70 && z > 20 && z < 70).toBe(false);
    }
  });

  it.each(readdirSync(fileURLToPath(new URL('../public/cities/', import.meta.url))))(
    'keeps every solid object of %s off the carriageways',
    async (id) => {
      const rapier = await loadRapier();
      const dir = fileURLToPath(new URL(`../public/cities/${id}/blocks/`, import.meta.url));
      const problems: string[] = [];
      const shelters = { mapped: 0, placed: 0 };
      const physics = new rapier.World({ x: 0, y: 0, z: 0 });
      const data = readdirSync(dir).map((f) => decodeBlock(new Uint8Array(readFileSync(dir + f))));
      for (const b of data) {
        const payload = buildBlock(b);
        shelters.mapped += b.points.filter((p) => p.kind === PointKind.BusStop).length;
        shelters.placed += payload.props.filter((p) => p.kind === PropKind.BusStop).reduce((n, p) => n + p.items.length / 4, 0);
        for (const _ of addColliders(rapier, physics, { ...payload, colliders: [] }, []));
      }
      physics.step();
      // Roads of all blocks, so that an object is also checked against the street behind a block border.
      for (const b of data) {
        for (const r of b.roads) {
          if (r.class > RoadClass.Residential) continue;
          for (let i = 0; i + 3 < r.points.length; i += 2) {
            const [ax, az, bx, bz] = r.points.slice(i, i + 4) as [number, number, number, number];
            const length = Math.hypot(bx - ax, bz - az);
            const yaw = -Math.atan2(bz - az, bx - ax);
            const shape = new rapier.Cuboid(length / 2, 1, r.width / 2 - 0.05);
            const at = { x: b.bx * BLOCK_SIZE + (ax + bx) / 2, y: 1, z: b.bz * BLOCK_SIZE + (az + bz) / 2 };
            physics.intersectionsWithShape(at, { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, shape, (c) => {
              problems.push(`${c.translation().x.toFixed(1)}, ${c.translation().z.toFixed(1)}`);
              return true;
            });
          }
        }
      }
      physics.free();
      expect(problems).toEqual([]);
      expect(shelters.placed).toBeGreaterThanOrEqual(shelters.mapped * 0.8);
    },
    60_000,
  );

  // Whatever cities the converter has produced must build without errors.
  const cities = fileURLToPath(new URL('../public/cities/', import.meta.url));
  it.each(readdirSync(cities))('builds every generated block of %s', (id) => {
    const dir = `${cities}${id}/blocks/`;
    for (const file of readdirSync(dir)) {
      const payload = buildBlock(decodeBlock(new Uint8Array(readFileSync(dir + file))));
      const meshes = [payload.ground, payload.asphalt, ...payload.cells.flatMap((c) => [c.near, c.far])];
      for (const m of meshes) {
        if (!m) continue;
        expect(m.position.some((v) => !Number.isFinite(v))).toBe(false);
        expectConsistentWinding(m);
      }
      const buffers = transferables(payload);
      expect(new Set(buffers).size).toBe(buffers.length);
    }
  }, 60_000);
});

describe('RoadIndex', () => {
  const index = new RoadIndex({ bx: -1, bz: 0 }, [
    road([0, 100, 512, 100]),
    road([200, 90, 200, 0], { class: RoadClass.Footway }),
  ]);
  it('finds the closest drivable road in world metres', () => {
    const hit = index.nearest(-312, 80, 50)!;
    expect(hit).toMatchObject({ x: -312, z: 100, distance: 20, block: { bx: -1, bz: 0 } });
    expect(hit.heading).toBeCloseTo(Math.PI / 2);
  });
  it('respects the distance limit, also from outside the block', () => {
    expect(index.nearest(-312, 80, 19)).toBeNull();
    expect(index.nearest(30, 100, 40)?.x).toBe(0);
  });
});

describe('BlockStreamer', () => {
  const grid = Array.from({ length: 81 }, (_, i) => ({ bx: (i % 9) - 4, bz: Math.floor(i / 9) - 4 }));
  type B = (typeof grid)[number];
  const setup = (load: (b: B) => Promise<B> = async (b) => b) => {
    const log = { removed: 0, changed: 0, failed: 0, loads: 0 };
    const streamer = new BlockStreamer<B, B, B>({
      blocks: grid,
      load: (b) => (log.loads++, load(b)),
      *install(b) {
        yield;
        return b;
      },
      remove: () => void log.removed++,
      changed: () => void log.changed++,
      failed: () => void log.failed++,
    });
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 60; i++) {
        streamer.pump(1000);
        await Promise.resolve().then(() => new Promise((r) => setImmediate(r)));
      }
    };
    return { streamer, log, settle };
  };

  it('has the nine blocks ready when loadAround resolves', async () => {
    const { streamer } = setup();
    await streamer.loadAround(10, 10);
    for (const key of ['-1_-1', '0_0', '1_1', '1_-1']) expect(streamer.views.has(key)).toBe(true);
  });

  it('frees blocks behind the player and stays bounded', async () => {
    const { streamer, log, settle } = setup();
    let most = 0;
    for (let x = -4 * BLOCK_SIZE; x < 4 * BLOCK_SIZE; x += 200) {
      streamer.setFocus(x, 0);
      await settle();
      most = Math.max(most, streamer.views.size);
    }
    expect(log.removed).toBeGreaterThan(10);
    expect(streamer.views.has('-4_0')).toBe(false);
    expect(most).toBeLessThanOrEqual(30);
    expect(log.loads - log.removed).toBe(streamer.views.size);
    expect(UNLOAD_DISTANCE).toBeGreaterThan(LOAD_DISTANCE);
  });

  it('retries, then reports the failure to loadAround and recovers when asked again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'performance'] });
    try {
      let broken = true;
      const { streamer, log } = setup(async (b) => {
        if (broken && b.bx === 0 && b.bz === 0) throw new Error('offline');
        return b;
      });
      const first = expect(streamer.loadAround(10, 10)).rejects.toThrow('offline');
      await vi.advanceTimersByTimeAsync(10_000);
      await first;
      expect(log.failed).toBe(1);
      broken = false;
      await streamer.loadAround(10, 10);
      expect(streamer.views.has('0_0')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('spreads the work over frames, and undoes a half-made block on dispose', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      let made = 0;
      const views: string[] = [];
      const streamer = new BlockStreamer<B, B, B>({
        blocks: [{ bx: 0, bz: 0 }],
        load: async (b) => b,
        *install(b) {
          let done = false;
          try {
            for (; made < 3; made++) {
              vi.advanceTimersByTime(5);
              yield;
            }
            done = true;
            return b;
          } finally {
            if (!done) made = 0;
          }
        },
        remove: () => {},
        changed: () => void views.push('changed'),
        failed: () => {},
      });
      streamer.setFocus(0, 0);
      streamer.pump(3);
      await vi.advanceTimersByTimeAsync(0);
      streamer.pump(3);
      expect(made).toBe(0);
      streamer.pump(3);
      expect(made).toBe(1);
      expect(streamer.views.size).toBe(0);
      streamer.dispose();
      expect(made).toBe(0);
      expect(views).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects who is waiting when the world is disposed', async () => {
    const { streamer } = setup(() => new Promise(() => {}));
    const waiting = expect(streamer.loadAround(0, 0)).rejects.toThrow('disposed');
    streamer.dispose();
    await waiting;
  });
});

describe('daylight', () => {
  it('has the sun in the south at noon, in the east in the morning, and night at midnight', () => {
    const noon = daylightAt(12, 41);
    expect(noon.z).toBeGreaterThan(0);
    expect(noon.darkness).toBe(0);
    expect(daylightAt(8, 41).x).toBeGreaterThan(0.5);
    expect(daylightAt(17, 41).x).toBeLessThan(-0.5);
    expect(daylightAt(0, 41).darkness).toBe(1);
    expect(Math.hypot(noon.x, noon.y, noon.z)).toBeCloseTo(1);
  });
  it('wraps hours', () => {
    expect(wrapHours(25)).toBe(1);
    expect(wrapHours(-1)).toBe(23);
    expect(wrapHours(-1e-20)).toBeLessThan(24);
  });
});

describe('building colliders', () => {
  let rapier: Rapier;
  beforeAll(async () => {
    rapier = await loadRapier();
  });

  it.each([20, 60])('stop a car-sized box at %i m/s and disappear with the block', (speed) => {
    const world = createPhysicsWorld(rapier, { minX: -512, minZ: -512, maxX: 512, maxZ: 512 });
    const before = world.colliders.len();
    const payload = buildBlock(block({ buildings: [building()] }));
    const colliders: import('@dimforge/rapier3d-compat').Collider[] = [];
    for (const _ of addColliders(rapier, world, payload, colliders));
    expect(world.colliders.len()).toBe(before + 1);

    const body = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setTranslation(70, 0.7, 110));
    world.createCollider(rapier.ColliderDesc.cuboid(2.1, 0.6, 0.9).setFriction(0), body);
    body.setLinvel({ x: speed, y: 0, z: 0 }, true);
    let farthest = 0;
    for (let i = 0; i < 180; i++) {
      world.step();
      farthest = Math.max(farthest, body.translation().x);
    }
    expect(farthest).toBeGreaterThan(97);
    expect(farthest).toBeLessThan(99.5);
    for (const c of colliders) world.removeCollider(c, false);
    expect(world.colliders.len()).toBe(before + 1);
    world.free();
  });
});
