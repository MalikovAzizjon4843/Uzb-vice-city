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
import type { TreeCollider } from '../src/world/blockColliders';
import { addColliders, thinTrees } from '../src/world/blockColliders';
import { BlockStreamer, LOAD_DISTANCE, UNLOAD_DISTANCE } from '../src/world/blockStreamer';
import { roundBends } from '../src/world/build/bends';
import { buildBlock } from '../src/world/build/buildBlock';
import type { Look } from '../src/world/build/facades';
import { ACCENTS, DESIGNS, FRAMES, LAYOUT_COUNT, PERIOD, TALL, Tile, designsFor, layoutTable, lookCode, planLooks, planWall, tileAt, wallCode } from '../src/world/build/facades';
import { LAYERS, TILE_SIZE, paintAtlas } from '../src/world/facadeAtlas';
import type { PaintedLine } from '../src/world/build/markings';
import { DASH_PERIOD, Marking, planMarkings } from '../src/world/build/markings';
import type { MeshData } from '../src/world/build/payload';
import { PropKind, SURFACE_SIZE, isTree, keptOf, transferables } from '../src/world/build/payload';
import { rasterize, simplifyRing, triangulate } from '../src/world/build/polygon';
import { Ground, KERB_WIDTH } from '../src/world/build/ground';
import { LIGHT_CELL, LIGHT_MARGIN, LIGHT_SIZE } from '../src/world/build/lightTile';
import { planMedians } from '../src/world/build/medians';
import { GroundLight } from '../src/world/groundLight';
import { GROUND_TILE, paintGround } from '../src/world/groundTextures';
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
      const { ground, asphalt, roads } = buildBlock(block({ roads: [road(points, { width })] }));
      expectConsistentWinding(ground!);
      expectConsistentWinding(asphalt!);
      // No gaps either: the middle of the road and points near both edges are covered at every bend.
      const drawn = roads[0]!.points;
      for (let i = 2; i + 2 < drawn.length; i += 2) {
        for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const reach = width * 0.4;
          expect(covers(asphalt!, drawn[i]! + dx * reach, drawn[i + 1]! + dz * reach)).toBe(true);
        }
      }
    }
  });

  it('makes a bend of the map a curve and leaves straight streets, corners and ends in place', () => {
    const turns = (p: readonly number[]): number[] =>
      Array.from({ length: p.length / 2 - 2 }, (_, i) => {
        const [ax, az, bx, bz, cx, cz] = p.slice(i * 2, i * 2 + 6) as [number, number, number, number, number, number];
        return Math.abs(Math.atan2((bx - ax) * (cz - bz) - (bz - az) * (cx - bx), (bx - ax) * (cx - bx) + (bz - az) * (cz - bz)));
      });
    const parts = [road([100, 100, 160, 100], { endNode: 1 }), road([160, 100, 220, 120, 280, 120], { startNode: 1 })];
    const [first, second] = roundBends(parts) as [Road, Road];
    expect(first.points.slice(0, 2)).toEqual([100, 100]);
    expect(second.points.slice(-2)).toEqual([280, 120]);
    expect(first.points.slice(-2)).toEqual(second.points.slice(0, 2));
    expect(Math.max(...turns([...first.points, ...second.points.slice(2)]))).toBeLessThan(0.1);

    // A side street holds the node in its place.
    const joined = roundBends([...parts, road([160, 100, 160, 200], { startNode: 1 })]);
    expect(joined[1]!.points.slice(0, 2)).toEqual([160, 100]);
    for (const points of [[100, 100, 200, 100], [100, 100, 160, 100, 160, 160]]) expect(roundBends([road(points)])[0]!.points).toEqual(points);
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
    const { items } = props.find((p) => p.kind === PropKind.StreetLamp)!;
    const lamps = Array.from({ length: items.length / 4 }, (_, i) => [
      Math.abs(items[i * 4]! - 200), Math.abs(items[i * 4 + 1]! - 200),
    ] as const);
    for (const [dx, dz] of lamps) expect(Math.min(dx, dz)).toBeGreaterThan(6);
    // The one on the map stood in the middle of the junction. The others are placed along the streets.
    const [dx, dz] = lamps.reduce((a, b) => (Math.hypot(...a) < Math.hypot(...b) ? a : b));
    expect(Math.min(dx, dz)).toBeGreaterThan(6.9);
    expect(Math.hypot(dx, dz)).toBeLessThan(15);
    expect(moveOffRoads(roads, 50, 50)).toEqual({ x: 50, z: 50 });
  });

  it('plants no tree on a road, in water or in a building', () => {
    const { props, surface } = buildBlock(
      block({
        roads: [road([0, 100, 512, 100])],
        areas: [
          { kind: AreaKind.Forest, name: '', rings: [rect(0, 0, 250, 250)] },
          { kind: AreaKind.Water, name: '', rings: [rect(150, 150, 200, 200)] },
        ],
        buildings: [building({ rings: [rect(20, 20, 70, 70)] })],
      }),
    );
    const trees = props.filter((p) => isTree(p.kind)).flatMap((p) => [...p.items]);
    expect(trees.length / 4).toBeGreaterThan(100);
    for (let i = 0; i < trees.length; i += 4) {
      const x = trees[i]!, z = trees[i + 1]!;
      expect([Surface.Grass, Surface.Ground]).toContain(surface[Math.floor(z) * SURFACE_SIZE + Math.floor(x)]);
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
      const built = data.map((b) => ({ b, payload: buildBlock(b) }));
      for (const { b, payload } of built) {
        shelters.mapped += b.points.filter((p) => p.kind === PointKind.BusStop).length;
        shelters.placed += payload.props.filter((p) => p.kind === PropKind.BusStop).reduce((n, p) => n + p.items.length / 4, 0);
        for (const _ of addColliders(rapier, physics, { ...payload, colliders: [] }, []));
      }
      physics.step();
      // Roads of all blocks, so that an object is also checked against the street behind a block border.
      for (const { b, payload } of built) {
        for (const r of payload.roads) {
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
      const meshes = [payload.ground, payload.asphalt, payload.markings, ...payload.kerbs, ...payload.cells.flatMap((c) => [c.near, c.far])];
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

describe('lane markings', () => {
  const lengthOf = ({ points }: PaintedLine): number =>
    points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]), 0);
  const total = (lines: PaintedLine[], style: number, where: (z: number) => boolean = () => true): number =>
    lines.filter((l) => l.style === style && where(l.points[0]![1])).reduce((sum, l) => sum + lengthOf(l), 0);
  const main = [road([100, 200, 200, 200], { endNode: 1 }), road([200, 200, 300, 200], { startNode: 1 })];
  const side = (over: Partial<Road> = {}): Road => road([200, 200, 200, 300], { startNode: 1, ...over });

  it('runs through a yard entrance and stops lane lines at a crossing street', () => {
    expect(total(planMarkings(main), Marking.Double)).toBeCloseTo(200);
    expect(total(planMarkings([...main, side({ class: RoadClass.Service, lanes: 1 })]), Marking.Double)).toBeCloseTo(200);
    // Each of the three arms has 100 m and loses half the other road (6 m) and 1.5 m.
    expect(total(planMarkings([...main, side()]), Marking.Double)).toBeCloseTo(300 - 3 * 7.5);
  });

  it('opens the edge line only on the side where the other street comes in', () => {
    const lines = planMarkings([...main, side()]);
    expect(total(lines, Marking.Solid, (z) => z < 200)).toBeCloseTo(200, 1);
    // The side street is 12 m wide and its carriageway may be entered by 0.3 m on both sides.
    const south = lines.filter((l) => l.style === Marking.Solid && l.points.every((p) => Math.abs(p[1] - 205.75) < 0.01));
    expect(south.reduce((sum, l) => sum + lengthOf(l), 0)).toBeCloseTo(200 - 11.4, 0);
  });

  it('has no line inside the fork of two streets, and none is covered by a road', () => {
    const fork = [
      road([100, 200, 200, 200], { endNode: 1, oneway: true }),
      road([200, 200, 300, 200], { startNode: 1, oneway: true }),
      road([200, 200, 300, 240], { startNode: 1, oneway: true }),
    ];
    for (const line of planMarkings(fork)) {
      for (const other of fork.slice(1)) {
        if (other === line.road || line.road === fork[0] || line.style === Marking.Dash) continue;
        const [ax, az, bx, bz] = other.points as [number, number, number, number];
        for (const [x, z] of line.points) {
          const length = Math.hypot(bx - ax, bz - az), t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / length;
          const across = Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / length;
          if (t > 0 && t < length) expect(across).toBeGreaterThan(6 - 0.35);
        }
      }
    }
    // The round end of a road once covered the lines of the next one, so no carriageway may carry any.
    const { asphalt, markings } = buildBlock(block({ roads: fork }));
    const codes = (mesh: MeshData): number[] => [...mesh.detail!].filter((_, i) => i % 4 === 3).map((c) => Math.floor(c / 16) % 8);
    expect(new Set(codes(asphalt!))).toEqual(new Set([Marking.None]));
    expect(codes(markings!)).not.toContain(Marking.None);
  });

  it('keeps lane lines out of a crossing and behind a stop line', () => {
    const points = [
      { kind: PointKind.Crossing, x: 200, z: 200, heading: 0, node: 1 }, { kind: PointKind.TrafficSignal, x: 300, z: 200, heading: 0, node: 2 },
    ];
    const roads = [main[0]!, road([200, 200, 300, 200], { startNode: 1, endNode: 2 })];
    const xs = planMarkings(roads, points).filter((l) => l.style === Marking.Double).map((l) => [l.points[0]![0], l.points.at(-1)![0]]);
    expect(xs.flat().map((x) => +x.toFixed(2))).toEqual([100, 197.8, 202.2, 294.4]);
  });

  it.each([4, 11, 13, 31, 100])('paints only whole dashes on %i m of road', (length) => {
    const lines = planMarkings([road([100, 200, 100 + length, 200], { oneway: true, lanes: 2 })]).filter((l) => l.style === Marking.Dash);
    expect(lines).toHaveLength(length < DASH_PERIOD / 2 ? 0 : 1);
    for (const { points } of lines) {
      expect(points[0]![2] % DASH_PERIOD).toBeCloseTo(0);
      expect(points.at(-1)![2] / DASH_PERIOD).toBeCloseTo(Math.round(length / DASH_PERIOD));
    }
  });

  it.each(readdirSync(fileURLToPath(new URL('../public/cities/', import.meta.url))))(
    'leaves no scraps of paint in %s',
    (id) => {
      const dir = fileURLToPath(new URL(`../public/cities/${id}/blocks/`, import.meta.url));
      const scraps: string[] = [];
      for (const file of readdirSync(dir)) {
        const { roads, points } = decodeBlock(new Uint8Array(readFileSync(dir + file)));
        for (const line of planMarkings(roads, points)) {
          const whole = line.road.points.slice(2).reduce((sum, v, i, p) => (i % 2 ? sum : sum + Math.hypot(v - line.road.points[i]!, p[i + 1]! - line.road.points[i + 1]!)), 0);
          // A short road has short lines, which its neighbours continue.
          if (lengthOf(line) < Math.min(1, whole * 0.3)) scraps.push(`${file} ${line.points[0]} ${lengthOf(line).toFixed(2)} of ${whole.toFixed(1)}`);
        }
      }
      expect(scraps).toEqual([]);
    },
  );
});

describe('street side', () => {
  const lightAt = (light: Uint8Array, x: number, z: number): number =>
    light[(Math.floor(z / LIGHT_CELL) + LIGHT_MARGIN) * LIGHT_SIZE + Math.floor(x / LIGHT_CELL) + LIGHT_MARGIN]!;
  const of = (payload: ReturnType<typeof buildBlock>, kind: number): number[][] => {
    const items = payload.props.find((p) => p.kind === kind)?.items ?? new Float32Array();
    return Array.from({ length: items.length / 4 }, (_, i) => [...items.subarray(i * 4, i * 4 + 4)]);
  };
  const divided = [
    road([20, 200, 490, 200], { oneway: true, lanes: 2, width: 7 }), road([490, 185, 20, 185], { oneway: true, lanes: 2, width: 7 }),
  ];

  it('lights a street with lamps that hang over it, and shines on the ground below', () => {
    const payload = buildBlock(block({ roads: [road([20, 200, 490, 200])] }));
    const lamps = of(payload, PropKind.StreetLamp);
    expect(lamps.length).toBeGreaterThan(20);
    for (const [x, z, yaw] of lamps as [number, number, number][]) {
      expect(Math.abs(z - 200)).toBeCloseTo(6.55);
      // The front looks at the middle of the road.
      expect(Math.sign(-Math.cos(yaw))).toBe(Math.sign(200 - z));
      expect(lightAt(payload.light, x, z)).toBeGreaterThan(120);
    }
    expect(lightAt(payload.light, 250, 300)).toBe(0);
  });

  it('shines out of shops only on the side of their windows', () => {
    const shop = building({ kind: BuildingKind.Retail, height: 4, rings: [rect(100, 100, 130, 120)] });
    const { light } = buildBlock(block({ buildings: [shop], roads: [road([20, 140, 200, 140], { class: RoadClass.Service })] }));
    expect(lightAt(light, 115, 122)).toBeGreaterThan(40);
    expect(lightAt(light, 115, 95)).toBe(0);
  });

  it('puts grass between two carriageways of one street, once a fence, and nothing across a junction', () => {
    const strips = planMedians(divided);
    expect(strips.map((s) => s.owner)).toEqual([true, false]);
    for (const s of strips) for (const { gap } of s.samples) expect(gap).toBeCloseTo(8);
    const cross = road([250, 0, 250, 400]);
    const cut = planMedians([...divided, cross])[0]!;
    expect(cut.samples.at(-1)!.s).toBeLessThan(230 - 5);
    expect(planMedians([divided[0]!, road([20, 185, 490, 185], { oneway: true, width: 7 })])).toEqual([]);
    // A narrow one has a fence in the middle, which stands there only once.
    const narrow = [divided[0]!, road([490, 191, 20, 191], { oneway: true, lanes: 2, width: 7 })];
    const fences = of(buildBlock(block({ roads: narrow })), PropKind.Fence);
    expect(fences.length).toBeGreaterThan(150);
    expect(new Set(fences.map(([x]) => x!.toFixed(1))).size).toBe(fences.length);
    for (const [, z] of fences) expect(z).toBeCloseTo(195.5);
  });

  it('has a kerb on both sides that stops at side streets and crossings', () => {
    const main = road([20, 200, 220, 200], { endNode: 1 }), side = road([220, 200, 220, 300], { startNode: 1 });
    const kerbs = (roads: Road[], points: BlockData['points'] = []): number[] =>
      buildBlock(block({ roads, points })).kerbs.flatMap((m) => (m ? [...m.position].filter((_, i, p) => i % 3 === 0 && Math.abs(p[i + 2]! - 206.1) < 0.2) : []));
    const plain = kerbs([main]);
    expect([Math.min(...plain), Math.max(...plain)]).toEqual([20, 220]);
    expect(Math.max(...kerbs([main, side]))).toBeLessThanOrEqual(220 - 6 + 0.1);
    const crossed = kerbs([main], [{ kind: PointKind.Crossing, x: 100, z: 200, heading: 0, node: 5 }]);
    expect(crossed.filter((x) => x > 98.5 && x < 101.5)).toEqual([]);
  });

  it('fades the edge of grass outwards only', () => {
    const { ground } = buildBlock(block({ areas: [{ kind: AreaKind.Grass, name: '', rings: [rect(100, 100, 150, 150)] }] }));
    const { position: p, detail } = ground!;
    for (let i = 0; i < p.length / 3; i++) {
      expect(detail![i * 4 + 3]).toBe(Ground.Grass);
      const outside = Math.max(100 - p[i * 3]!, p[i * 3]! - 150, 100 - p[i * 3 + 2]!, p[i * 3 + 2]! - 150);
      expect(detail![i * 4]).toBe(outside > 0.01 ? 1 : 0);
    }
    expectConsistentWinding(ground!);
  });

  it('sorts props into cells, and leaves out the same trees in the picture and in the physics', async () => {
    const payload = buildBlock(block({ areas: [{ kind: AreaKind.Forest, name: '', rings: [rect(0, 0, 250, 250)] }] }));
    for (const { items, starts } of payload.props) {
      expect(starts.at(-1)).toBe(items.length / 4);
      for (let c = 0; c < 64; c++) {
        for (let i = starts[c]!; i < starts[c + 1]!; i++) {
          expect(Math.floor(items[i * 4 + 1]! / 64) * 8 + Math.floor(items[i * 4]! / 64)).toBe(c);
        }
      }
    }
    const rapier = await loadRapier();
    const physics = new rapier.World({ x: 0, y: 0, z: 0 });
    const trees: TreeCollider[] = [];
    for (const _ of addColliders(rapier, physics, payload, [], trees));
    const drawn = (share: number): number =>
      payload.props.reduce((sum, { starts }) => sum + [...starts.slice(1)].reduce((n, end, c) => n + keptOf(end - starts[c]!, share), 0), 0);
    for (const share of [0.4, 1]) {
      thinTrees(trees, share);
      expect(trees.filter((t) => t.collider.isEnabled())).toHaveLength(drawn(share));
    }
    expect(drawn(0.4)).toBeLessThan(trees.length * 0.6);
    physics.free();
  });

  it('keeps light at a block border also when one of the two blocks comes back', () => {
    const lit = (bx: number, roads: Road[]) => ({ bx, bz: 0, light: buildBlock(block({ bx, roads })).light });
    // Its lamps stand 5.5 m from the border and shine across it.
    const west = lit(-1, [road([500, 490, 500, 20], { width: 12, oneway: true })]), east = lit(0, []);
    const light = new GroundLight();
    const data = light.texture.image.data as Uint8Array;
    const beyond = (): number => Math.max(...Array.from({ length: 250 }, (_, z) => data[z * 2048 + 1]!));
    light.add(west, []);
    expect(beyond()).toBeGreaterThan(10);
    light.add(east, [west]);
    expect(beyond()).toBeGreaterThan(10);
    light.add({ ...west, light: new Uint8Array(west.light.length) }, [east]);
    light.add(east, []);
    expect(beyond()).toBe(0);
    light.dispose();
  });

  it('paints ground whose average keeps the colour', () => {
    const texels = paintGround(), size = GROUND_TILE ** 2;
    for (let layer = 0; layer * size * 4 < texels.length; layer++) {
      let sum = 0;
      for (let i = 0; i < size; i++) sum += texels[(layer * size + i) * 4 + 2]!;
      expect(sum / size / 255).toBeCloseTo(0.5, 1);
    }
  });

  it('is never wider at the kerb than the painted one', () => {
    const { kerbs } = buildBlock(block({ roads: [road([20, 200, 220, 200])] }));
    for (const m of kerbs) {
      if (!m) continue;
      expectConsistentWinding(m);
      for (let i = 0; i < m.position.length; i += 3) {
        const out = Math.abs(m.position[i + 2]! - 200) - 6;
        expect(out).toBeGreaterThan(-0.01);
        expect(out).toBeLessThan(KERB_WIDTH + 0.01);
      }
    }
  });
});

describe('facades', () => {
  const street = road([0, 140, 512, 140]);
  const flats = (x: number, over: Partial<Building> = {}): Building =>
    building({ seed: 7, kind: BuildingKind.Apartments, height: 16, rings: [rect(x, 100, x + 45, 115)], ...over });
  const heights = (mesh: MeshData): number[] => [...mesh.position.filter((_, i) => i % 3 === 1)];

  it('chooses by kind, floors and area', () => {
    const big = [rect(100, 100, 160, 130)], small = [rect(100, 100, 110, 110)];
    expect(designsFor(building({ kind: BuildingKind.Apartments, height: 29, rings: big }))).toContain('panelPlain');
    expect(designsFor(building({ kind: BuildingKind.Office, height: 45, rings: big }))).toEqual(['glassCurtain', 'glassBands', 'glassGrid']);
    expect(designsFor(building({ kind: BuildingKind.Civic, height: 13, rings: big }))).toContain('civicColumns');
    expect(designsFor(building({ kind: BuildingKind.Retail, height: 4, rings: big }))).toContain('shopsPlain');
    expect(designsFor(building({ kind: BuildingKind.House, height: 3.2, rings: small }))).toContain('yardGate');
    expect(designsFor(building({ kind: BuildingKind.Mosque, height: 9, rings: big }))).toEqual(['monument']);
  });

  it('sets the entrance floor and the crown of a glass tower apart, on every side', () => {
    const [look] = planLooks(block({ buildings: [building({ kind: BuildingKind.Office, height: 64, rings: [rect(100, 100, 130, 130)] })] }));
    for (const front of [true, false]) {
      const wall = planWall(look!, 30, 20, front, true);
      const tiles = Array.from({ length: 20 }, (_, floor) => tileAt(wall, 3, floor));
      expect(tiles[0]).toBe(Tile.Lobby);
      expect(tiles.slice(18)).toEqual([Tile.Crown, Tile.Crown]);
      expect(tiles.slice(1, 18)).not.toContain(Tile.Crown);
    }
  });

  it('gives neighbours with the same seed different looks, always the same ones', () => {
    const data = block({ roads: [street], buildings: [flats(100), flats(150), flats(200), flats(250)] });
    const looks = planLooks(data);
    for (let i = 1; i < looks.length; i++) {
      expect([looks[i]!.design, looks[i]!.wall]).not.toEqual([looks[i - 1]!.design, looks[i - 1]!.wall]);
    }
    expect(planLooks(data)).toEqual(looks);
  });

  it('has the entrance on the side of the street', () => {
    const b = flats(100), [look] = planLooks(block({ roads: [street], buildings: [b] }));
    const ring = b.rings[0]!;
    look!.fronts.forEach((front, i) => {
      const z = [ring[i * 2 + 1]!, ring[((i + 1) % 4) * 2 + 1]!];
      expect(front).toBe(z[0] === 115 && z[1] === 115);
    });
    const wall = planWall(look!, 45, 5, true, true);
    const ground = Array.from({ length: wall.columns }, (_, c) => tileAt(wall, c, 0));
    expect(ground.some((t) => t === Tile.PanelDoor || t === Tile.BrickDoor)).toBe(true);
    // A part that hangs in the air has none.
    const hanging = planWall(look!, 45, 5, true, false);
    expect(ground.some((_, c) => tileAt(hanging, c, 1) === Tile.PanelDoor)).toBe(false);
  });

  it('tells the shader the same tiles as the geometry', () => {
    const table = layoutTable();
    expect(table).toHaveLength(LAYOUT_COUNT * 3 * PERIOD * 4);
    expect(LAYOUT_COUNT).toBeLessThanOrEqual(127);
    const base: Omit<Look, 'design'> = { wall: 0, accent: ACCENTS.length - 1, frame: FRAMES.length - 1, age: 3, shops: false, bay: 3, seed: 65535, fronts: [] };
    for (const design of Object.keys(DESIGNS) as Look['design'][]) {
      for (const [length, front, levels] of [[40, true, 6], [70, false, 63], [9, false, 1], [1, true, 2]] as const) {
        const wall = planWall({ ...base, design }, length, levels, front, true);
        // Decoded in the way of materials.ts, after a trip through a 32-bit float.
        const code = Math.fround(wallCode(wall)) - 1;
        for (let floor = 0; floor < levels; floor++) {
          const row = floor === 0 ? 0 : floor > Math.floor(code / 1024) - (Math.floor(code / 1024) >= TALL ? 2.5 : 1.5) ? 2 : 1;
          const column = (5 + (Math.floor(code / 128) % 8)) & (PERIOD - 1);
          expect(table[(((code % 128) * 3 + row) * PERIOD + column) * 4]).toBe(tileAt(wall, 5, floor));
        }
      }
    }
    const look = Math.fround(lookCode({ ...base, design: 'shed' }));
    expect([Math.floor(look / 16384), Math.floor(look / 4096) % 4, Math.floor(look / 256) % 16]).toEqual([3, FRAMES.length - 1, ACCENTS.length - 1]);
  });

  it('paints every layer, and never more than a whole texel', () => {
    const atlas = paintAtlas();
    expect(atlas).toHaveLength(LAYERS * TILE_SIZE ** 2 * 4);
    expect(new Set(Object.values(Tile)).size).toBe(LAYERS);
    let over = 0;
    const seen = new Set<number>();
    for (let i = 0; i < atlas.length; i += 4) {
      const sum = atlas[i]! + atlas[i + 1]! + atlas[i + 2]! + atlas[i + 3]!;
      if (sum > 255) over++;
      if (sum > 0) seen.add(Math.floor(i / (TILE_SIZE ** 2 * 4)));
    }
    expect(over).toBe(0);
    expect(seen.size).toBe(LAYERS);
  });

  it('puts balconies outside of the walls, but not into a neighbour or above the roof', () => {
    const variants = Array.from({ length: 12 }, (_, seed) => flats(100, { seed }));
    const trims = variants.map((b) => buildBlock(block({ roads: [street], buildings: [b] })).trims.filter((t) => t !== null));
    const most = Math.max(...trims.flat().map((t) => t.index.length / 3));
    expect(most).toBeGreaterThan(100);
    expect(most).toBeLessThan(700);
    for (const t of trims.flat()) {
      expectConsistentWinding(t);
      expect(Math.max(...heights(t))).toBeLessThanOrEqual(16.001);
    }
    const next = building({ height: 16, rings: [rect(100, 115.5, 145, 125)] });
    for (const b of variants) {
      const { trims: both } = buildBlock(block({ roads: [street], buildings: [b, next] }));
      const inside = both.some((t) => t?.position.some((_, i) => i % 3 === 0 && t.position[i + 2]! > 116 && t.position[i + 2]! < 124));
      expect(inside).toBe(false);
    }
  });

  it('puts columns before a big civic building only where no road is', () => {
    const palace = (seed: number): Building => building({ seed, kind: BuildingKind.Civic, height: 13, rings: [rect(100, 100, 160, 130)] });
    const added = (z: number, seed: number): number => {
      const count = (roads: Road[]): number =>
        buildBlock(block({ roads, buildings: [palace(seed)] })).colliders.reduce((n, c) => n + c.vertices.length / 3, 0);
      return count([road([0, z, 512, z])]) - 8;
    };
    const seeds = Array.from({ length: 10 }, (_, i) => i);
    // Four posts of eight corners, at the main entrance only.
    expect(new Set(seeds.map((s) => added(150, s)))).toEqual(new Set([0, 32]));
    expect(seeds.every((s) => added(137, s) === 0)).toBe(true);
  });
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
