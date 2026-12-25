import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { LoadedBlock, MapPoint, Road, TrafficEvent } from '../src/contracts';
import { FIXED_DT, PointKind, RoadClass, decodeBlock } from '../src/contracts';
import { createPhysicsWorld, loadRapier } from '../src/core/physics';
import type { PlayerBox } from '../src/traffic/carBodies';
import { CarBodies, boxOf } from '../src/traffic/carBodies';
import { CAR_TYPES } from '../src/traffic/carTypes';
import type { Car, CarSurroundings, Obstacle } from '../src/traffic/cars';
import { CarSim } from '../src/traffic/cars';
import { boxesTouch } from '../src/traffic/overlap';
import { Path, offsetLine } from '../src/traffic/path';
import { wantedCars, wantedWalkers } from '../src/traffic/population';
import { createRandom } from '../src/traffic/random';
import type { Lane, Movement } from '../src/traffic/roadGraph';
import { RoadGraph, hasTraffic, lanesOf, movesOf } from '../src/traffic/roadGraph';
import { lightAt, mayGo } from '../src/traffic/signals';
import { Pavements, cornerAt, crossingRule, isWalkable, walkArms } from '../src/traffic/walkPaths';
import type { WalkerSurroundings } from '../src/traffic/walkers';
import { WalkerSim } from '../src/traffic/walkers';
import { RoadIndex } from '../src/world/roadIndex';

const road = (points: number[], startNode: number, endNode: number, over: Partial<Road> = {}): Road => ({
  class: RoadClass.Secondary, oneway: false, bridge: false, tunnel: false, roundabout: false, unpaved: false,
  lanes: 4, layer: 0, width: 12, speedLimit: 60, name: '', startNode, endNode, points, ...over,
});
const light = (x: number, z: number, node: number): MapPoint => ({ kind: PointKind.TrafficSignal, x, z, heading: 0, node });
const block = (roads: Road[], points: MapPoint[] = [], bx = 0): LoadedBlock => ({ bx, bz: 0, roads, points });
const graphOf = (...blocks: LoadedBlock[]): RoadGraph => {
  const graph = new RoadGraph();
  graph.update(blocks);
  return graph;
};
/** Four 100 m arms around node 0 at (200, 200), clockwise from north. */
const junction = (over: Partial<Road>[] = []): Road[] => [
  road([200, 200, 200, 100], 0, 1, over[0]),
  road([200, 200, 300, 200], 0, 2, over[1]),
  road([200, 200, 200, 300], 0, 3, over[2]),
  road([200, 200, 100, 200], 0, 4, over[3]),
];
const FAR_AWAY = { x: 9999, z: 9999, heading: 0, vx: 0, vz: 0 };
const around = (time: number, over: Partial<CarSurroundings> = {}): CarSurroundings => ({
  time, player: FAR_AWAY, obstacles: [], weather: { wetness: 0, visibility: 900 }, isVisible: () => true, ...over,
});
const cities = readdirSync(fileURLToPath(new URL('../public/cities/', import.meta.url)));
const generated = (id: string): LoadedBlock[] => {
  const dir = fileURLToPath(new URL(`../public/cities/${id}/blocks/`, import.meta.url));
  return readdirSync(dir).map((f) => decodeBlock(new Uint8Array(readFileSync(dir + f))));
};

/** A crooked town: bent streets of every size, one-way pairs, skew junctions, crossings and lights. */
function crookedTown(seed: number): LoadedBlock {
  const random = createRandom(seed);
  const SIDE = 8;
  const at = Array.from({ length: SIDE * SIDE }, (_, i) => [
    25 + (i % SIDE) * 65 + random() * 40 - 20, 25 + Math.floor(i / SIDE) * 65 + random() * 40 - 20,
  ] as const);
  const kinds: Partial<Road>[] = [
    { class: RoadClass.Primary, lanes: 6, width: 21 }, { class: RoadClass.Secondary, lanes: 3, width: 10 },
    { class: RoadClass.Primary, lanes: 2, width: 7, oneway: true }, { class: RoadClass.Tertiary, lanes: 2, width: 7 },
    { class: RoadClass.Residential, lanes: 2, width: 6 }, { class: RoadClass.Residential, lanes: 1, width: 5 },
  ];
  const roads: Road[] = [];
  const points: MapPoint[] = [];
  let extra = 1000;
  const connect = (a: number, b: number, line: number): void => {
    if (random() < 0.15) return;
    const kind = kinds[Math.floor(createRandom(line + seed * 100)() * kinds.length)]!;
    const [[ax, az], [bx, bz]] = [at[a]!, at[b]!];
    const mid = [(ax + bx) / 2 + random() * 8 - 4, (az + bz) / 2 + random() * 8 - 4] as const;
    // Real maps have pieces of a few centimetres, for example where a road cuts the corner of a block.
    if (random() < 0.4) {
      const length = [0.0313, 0.0625, 0.5, 2, 5][Math.floor(random() * 5)]!;
      const t = 1 - length / Math.hypot(bx - ax, bz - az);
      const cut = [ax, az, bx, bz].map((v) => Math.round(v * 32) / 32);
      const at = [ax + (bx - ax) * t, az + (bz - az) * t].map((v) => Math.round(v * 32) / 32);
      if (at[0] === cut[2] && at[1] === cut[3]) at[0]! += 1 / 32;
      const node = extra++;
      return void roads.push(road([ax, az, ...at], a, node, kind), road([...at, bx, bz], node, b, kind));
    }
    if (random() < 0.5) return void roads.push(road([ax, az, ...mid, bx, bz], a, b, kind));
    const node = extra++;
    roads.push(road([ax, az, ...mid], a, node, kind), road([...mid, bx, bz], node, b, kind));
    if (random() < 0.5) points.push({ kind: PointKind.Crossing, x: mid[0], z: mid[1], heading: 0, node });
  };
  for (let i = 0; i < SIDE; i++) {
    for (let j = 0; j < SIDE; j++) {
      if (j + 1 < SIDE) connect(i * SIDE + j, i * SIDE + j + 1, i);
      if (i + 1 < SIDE) connect(i * SIDE + j, i * SIDE + SIDE + j, SIDE + j);
      if (random() < 0.3) points.push(light(...at[i * SIDE + j]!, i * SIDE + j));
    }
  }
  return block(roads, points);
}

const overlap = (a: Car, b: Car): boolean => boxesTouch(boxOf(a), boxOf(b), -0.15);

const describePlace = (car: Car): string => {
  const piece = car.route[0]!;
  const edge = piece.kind === 'lane' ? piece.edge : piece.from.edge;
  const { class: c, width, lanes, oneway } = edge.road;
  const what = piece.kind === 'lane' ? `lane ${piece.index}` : `${piece.turn} at node ${piece.node.id} (${piece.node.arms.length} arms)`;
  const at = edge.points.slice(0, 2).concat(edge.points.slice(-2)).map((v) => v.toFixed(1));
  return `[${what}, class ${c}, ${width} m, ${lanes} lanes${oneway ? ' one-way' : ''}, ${at.join(' ')}]`;
};

describe('paths', () => {
  it('moves a line to the right', () => {
    expect(offsetLine([0, 0, 0, -10], 2)).toEqual([2, 0, 2, -10]);
  });
  it('gives positions, directions and bends', () => {
    const path = new Path([0, 0, 10, 0, 10, 10]);
    expect(path.length).toBe(20);
    const p = path.at(15, { x: 0, z: 0, dx: 0, dz: 0 });
    expect([p.x, p.z]).toEqual([10, 5]);
    expect(path.slows[0]!.s).toBe(10);
    expect(path.project(12, 4)).toEqual({ s: 14, distance: 2 });
  });
});

describe('RoadGraph', () => {
  it('puts lanes on the right-hand side and stops them before the junction', () => {
    const graph = graphOf(block(junction()));
    const [out, back] = lanesOf([...graph.edges.values()][0]!);
    expect([out.length, back.length]).toEqual([2, 2]);
    // The northern arm: leaving goes north, so right is east.
    expect(out.map((l) => l.path.points[0])).toEqual([201.5, 204.5]);
    expect(back.map((l) => l.path.points[0])).toEqual([198.5, 195.5]);
    expect(out[0]!.path.points[1]).toBeLessThan(194);
  });

  it('turns right from the outer lane, left from the inner one, and never against one-way traffic', () => {
    const graph = graphOf(block(junction([{}, { oneway: true, lanes: 2 }, {}, { oneway: true, lanes: 2 }])));
    const moves = movesOf(graph.nodes.get(0)!);
    expect(moves.length).toBeGreaterThan(0);
    for (const m of moves) {
      if (m.turn === 'right') expect(m.from.index).toBe(1);
      if (m.turn === 'left') expect(m.from.index).toBe(0);
      expect(m.from.edge.road.oneway).toBe(false);
    }
  });

  it('knows which ways cross', () => {
    const moves = movesOf(graphOf(block(junction())).nodes.get(0)!);
    const find = (from: number, turn: string, index: number): Movement =>
      moves.find((m) => m.from.edge.road.endNode === from && m.turn === turn && m.from.index === index)!;
    const north = find(1, 'straight', 0);
    expect(north.conflicts.has(find(2, 'straight', 0))).toBe(true);
    expect(north.conflicts.has(find(3, 'straight', 0))).toBe(false);
    expect(north.conflicts.has(find(3, 'left', 0))).toBe(true);
    expect(find(1, 'right', 1).conflicts.has(find(3, 'straight', 1))).toBe(false);
  });

  it('leaves out yards and lanes too narrow for two cars', () => {
    const graph = graphOf(block(junction([{ class: RoadClass.Service }, { width: 3.5, lanes: 1 }])));
    expect(movesOf(graph.nodes.get(0)!).every((m) => m.turn !== 'straight' && m.from.edge.road.width === 12)).toBe(true);
  });

  it('joins roads over a block border and keeps far lanes when a block goes', () => {
    const west = block([road([100, 50, 300, 50], 1, 2), road([300, 50, 512, 50], 2, 9)]);
    const east = block([road([0, 50, 200, 50], 9, 5)], [], 1);
    const graph = graphOf(west, east);
    const kept = lanesOf(graph.edges.get(west.roads[0]!)!)[0][0]!;
    const cut = lanesOf(graph.edges.get(west.roads[1]!)!)[0][0]!;
    expect(movesOf(graph.nodes.get(9)!).filter((m) => m.turn === 'straight')).toHaveLength(4);
    graph.update([west]);
    expect([kept.alive, cut.alive]).toEqual([true, false]);
    expect(graph.nodes.get(9)!.arms).toHaveLength(1);
    expect(graph.nodes.has(5)).toBe(false);
  });
});

describe('traffic lights', () => {
  it('never show green to crossing roads', () => {
    const graph = graphOf(block(junction(), [light(200, 200, 0)]));
    expect(graph.approaches).toHaveLength(4);
    const phases = new Set(graph.approaches.map((a) => a.phase));
    expect(phases.size).toBe(2);
    const { plan } = graph.approaches[0]!;
    let greens = 0;
    for (let t = 0; t < 200; t += 0.25) {
      const open = [0, 1].filter((p) => lightAt(plan, p as 0 | 1, t).light !== 'red' && lightAt(plan, p as 0 | 1, t).light !== 'redYellow');
      expect(open.length).toBeLessThan(2);
      greens += open.length;
    }
    expect(greens).toBeGreaterThan(500);
  });

  it('on an approach stop only cars that drive towards the junction', () => {
    const roads = junction();
    roads[0] = road([200, 200, 200, 180], 0, 10);
    roads.push(road([200, 180, 200, 60], 10, 1));
    const graph = graphOf(block(roads, [light(200, 180, 10)]));
    expect(graph.approaches).toHaveLength(1);
    expect(graph.approaches[0]!.arm.edge.road.endNode).toBe(1);
  });

  it('take the marked crossing next to them instead of a second one', () => {
    const graph = graphOf(block([
      road([100, 200, 200, 200], 1, 2), road([200, 200, 206, 200], 2, 3), road([206, 200, 400, 200], 3, 4),
    ], [light(200, 200, 2), { kind: PointKind.Crossing, x: 206, z: 200, heading: 0, node: 3 }]));
    const [at, beside] = [graph.nodes.get(2)!, graph.nodes.get(3)!];
    expect(crossingRule(at.arms[0]!)).toBeNull();
    expect(crossingRule(beside.arms[0]!)).toBe('light');
    expect(beside.crossingLight!.arm.node).toBe(at);
  });

  it('of several nodes form one junction without stops inside', () => {
    // A road of two carriageways, 20 m apart, crossed by one street.
    const one = { oneway: true, lanes: 2, width: 7 };
    const graph = graphOf(block([
      road([190, 300, 190, 200], 1, 20, one), road([190, 200, 190, 100], 20, 2, one),
      road([210, 100, 210, 200], 3, 21, one), road([210, 200, 210, 300], 21, 4, one),
      road([100, 200, 190, 200], 5, 20), road([190, 200, 210, 200], 20, 21), road([210, 200, 300, 200], 21, 6),
    ], [light(190, 200, 20), light(210, 200, 21)]));
    expect(graph.approaches).toHaveLength(4);
    expect(new Set(graph.approaches.map((a) => a.plan)).size).toBe(1);
  });
});

describe('cars', () => {
  const run = (sim: CarSim, seconds: number, each?: (t: number) => void, over: () => Partial<CarSurroundings> = () => ({}), from = 0): void => {
    for (let i = 0; i < seconds * 60; i++) {
      const t = from + i * FIXED_DT;
      sim.step(FIXED_DT, around(t, over()));
      each?.(t);
    }
  };
  const straight = (over: Partial<Road> = {}): Lane => lanesOf([...graphOf(block([road([0, 100, 500, 100], 1, 2, over)])).edges.values()][0]!)[0][0]!;
  const silent = (): void => {};

  it('reach the limit on a free road and brake for a standing obstacle without touching it', () => {
    const sim = new CarSim(createRandom(1), silent);
    const car = sim.spawn(straight(), 10, false)!;
    const wall: Obstacle = { x: 300, z: car.z, radius: 1, vx: 0, vz: 0 };
    let fastest = 0, honks = 0;
    const honking = new CarSim(createRandom(1), (e: TrafficEvent) => void (honks += Number(e.kind === 'horn')));
    honking.spawn(straight({ lanes: 2, width: 7 }), 250, true);
    run(sim, 25, () => void (fastest = Math.max(fastest, car.speed)), () => ({ obstacles: [wall] }));
    expect(fastest * 3.6).toBeGreaterThan(44);
    expect(fastest * 3.6).toBeLessThan(66);
    // The wall is on this lane, so the driver changed to the free one next to it or waits before it.
    expect(car.x < 298 - 2 || Math.abs(car.z - wall.z) > 2).toBe(true);
    run(honking, 25, undefined, () => ({ obstacles: [{ ...wall, z: 101.75 }] }));
    expect(honking.cars[0]!.x).toBeLessThan(298);
    expect(honking.cars[0]!.x).toBeGreaterThan(290);
    expect(honks).toBeGreaterThan(0);
  });

  it('wait at red and go at green', () => {
    const graph = graphOf(block(junction(), [light(200, 200, 0)]));
    const approach = graph.approaches[0]!;
    const from = movesOf(graph.nodes.get(0)!).find((m) => m.approach === approach)!.from;
    let red = 0;
    while (lightAt(approach.plan, approach.phase, red).light !== 'red') red += 0.5;
    const sim = new CarSim(createRandom(3), silent);
    const car = sim.spawn(from, 5)!;
    let crossedAt = -1;
    run(sim, 60, (t) => {
      if (crossedAt < 0 && car.route[0]!.kind === 'move') crossedAt = t;
    }, undefined, red);
    expect(crossedAt).toBeGreaterThan(0);
    expect(mayGo(lightAt(approach.plan, approach.phase, crossedAt).light)).toBe(true);
  });

  it('drive back to the lane after a crash', () => {
    const lane = straight();
    const sim = new CarSim(createRandom(1), silent);
    const car = sim.spawn(lane, 100)!;
    sim.knock(car);
    Object.assign(car, { x: 110, z: lane.path.points[1]! + 3, heading: Math.PI / 2 + 0.4, speed: 0 });
    run(sim, 14);
    expect(car.mode).toBe('driving');
    expect(car.shift.left).toBe(0);
    expect(Math.min(...lanesOf(lane.edge)[0].map((l) => l.path.project(car.x, car.z).distance))).toBeLessThan(0.01);
  });

  // Every generated city must keep moving without cars driving through each other.
  const maps = [
    ...cities.map((id) => [id, () => generated(id), 200] as const),
    ...[1, 2, 3, 4, 5, 6].map((seed) => [`crooked town ${seed}`, () => [crookedTown(seed)], 60] as const),
  ];
  it.each(maps)('keep moving in %s for five minutes and do not run into each other', (_id, blocks, most) => {
    const graph = graphOf(...blocks());
    const random = createRandom(7);
    const sim = new CarSim(random, silent);
    const lanes = [...graph.edges.values()].flatMap((e) => lanesOf(e).flat()).filter((l) => l.path.length > 15);
    const refill = (): void => {
      for (let i = 0; i < 40 && sim.cars.length < most; i++) {
        const lane = lanes[Math.floor(random() * lanes.length)]!;
        sim.spawn(lane, random() * lane.path.length);
      }
    };
    for (let i = 0; i < 10; i++) refill();
    const places = new Map<string, number>();
    let overlaps = 0, checks = 0, moving = 0, ran = 0;
    const inside = new Map<Car, unknown>();
    const isRed = ({ approach }: Movement, t: number): boolean =>
      !!approach && lightAt(approach.plan, approach.phase, t).light === 'red';
    const unseen = (): Partial<CarSurroundings> => ({ isVisible: () => false });
    run(sim, 300, (t) => {
      const step = Math.round(t * 60);
      for (const car of sim.cars) {
        const next = car.route[1];
        const nose = car.s + CAR_TYPES[car.type]!.halfLength - car.route[0]!.path.length;
        if (next?.kind !== 'move' || nose < 0.5 || inside.get(car) === next) continue;
        inside.set(car, next);
        if (isRed(next, t) && isRed(next, t - 0.2)) ran++;
      }
      if (step % 15 !== 0) return;
      if (step % 60 === 0) refill();
      for (let i = 0; i < sim.cars.length; i++) {
        checks++;
        if (sim.cars[i]!.speed > 1) moving++;
        for (let j = 0; j < i; j++) {
          if (!overlap(sim.cars[i]!, sim.cars[j]!)) continue;
          overlaps++;
          const place = [sim.cars[i]!, sim.cars[j]!].map(describePlace).sort().join(' and ');
          places.set(place, (places.get(place) ?? 0) + 1);
        }
      }
    }, unseen);
    expect(sim.cars.length).toBeGreaterThan(most / 2);
    // The message names the worst places, so that a new city can be repaired from the output alone.
    const worst = [...places].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([place, n]) => `${n} x ${place}`);
    expect(overlaps / checks, worst.join('\n')).toBeLessThan(0.002);
    expect(sim.cars.every((c) => Number.isFinite(c.x + c.z + c.s + c.speed))).toBe(true);
    expect(moving / checks).toBeGreaterThan(0.45);
    expect(ran).toBe(0);
  }, 120_000);

  it('get a finite path on pieces of any length', () => {
    for (const length of [1 / 32, 1 / 16, 0.3, 1]) {
      const graph = graphOf(block([road([100, 100, 100, 100 + length], 1, 2), road([100, 100 + length, 100, 300], 2, 3), road([100, 100, 200, 90], 1, 4)]));
      const paths = [...graph.edges.values()].flatMap((e) => lanesOf(e).flat()).map((l) => l.path);
      for (const node of graph.nodes.values()) paths.push(...movesOf(node).map((m) => m.path));
      for (const path of paths) {
        const p = path.at(path.length / 2, { x: 0, z: 0, dx: 0, dz: 0 });
        expect([...path.points, path.length, p.x, p.z, p.dx, p.dz].every(Number.isFinite)).toBe(true);
        expect(Math.hypot(p.dx, p.dz)).toBeCloseTo(1);
      }
    }
  });
});

describe('pavements', () => {
  it('meet at corners outside every road of the junction', () => {
    const node = graphOf(block(junction())).nodes.get(0)!;
    const arms = walkArms(node);
    const corners = arms.map((_, k) => cornerAt(node, arms, k));
    expect(corners[0]!.x).toBeCloseTo(207.6);
    expect(corners[0]!.z).toBeCloseTo(192.4);
    for (const { x, z } of corners) expect(Math.min(Math.abs(x - 200), Math.abs(z - 200))).toBeGreaterThan(6.5);
  });

  it('lead from corner to corner beside the road', () => {
    const graph = graphOf(block(junction()));
    const edge = [...graph.edges.values()][1]!;
    const [left, right] = new Pavements().of(edge);
    // The eastern arm: from its start the right side is south.
    for (let i = 3; i < right.path.points.length - 2; i += 2) expect(right.path.points[i]).toBeCloseTo(207.6);
    expect(left.path.points[1]).toBeCloseTo(192.4);
  });
});

describe('people', () => {
  const setup = (roads: Road[], points: MapPoint[] = []) => {
    const events: TrafficEvent[] = [];
    const graph = graphOf(block(roads, points));
    const pavements = new Pavements();
    const random = createRandom(5);
    const sim = new WalkerSim(random, pavements, (e) => void events.push(e));
    const cars = new CarSim(random, () => {});
    const player: PlayerBox = { ...FAR_AWAY, halfLength: 2.15, halfWidth: 0.9 };
    const scene = (time: number, over: Partial<WalkerSurroundings> = {}): WalkerSurroundings => ({
      ...around(time), playerBox: player, cars: cars.cars, isWalled: () => false, isOnRoad: () => false, ...over,
    });
    const edges = [...graph.edges.values()];
    return { events, graph, pavements, sim, cars, scene, edges, random };
  };

  it('walk without jumps, stay off the road except on crossings, and cross only at red for cars', () => {
    const { sim, scene, edges, pavements, graph } = setup(junction(), [light(200, 200, 0)]);
    for (let i = 0; i < 40; i++) sim.spawn(pavements.of(edges[i % 4]!)[i % 2]!, (i + 1) / 42, scene(0));
    let crossed = 0, startedAtGreen = 0, onRoad = 0;
    const before = new Map<unknown, string>();
    for (let i = 0; i < 60 * 240; i++) {
      const t = i * FIXED_DT;
      sim.step(FIXED_DT, scene(t));
      for (const w of sim.walkers) {
        expect(Math.hypot(w.now.x - w.before.x, w.now.z - w.before.z)).toBeLessThan(0.12);
        if (w.state === 'crossing' && before.get(w) === 'waiting') {
          crossed++;
          const a = graph.approaches.find((s) => s.arm === w.crossing!.walk.arm)!;
          if (lightAt(a.plan, a.phase, t).light !== 'red') startedAtGreen++;
        }
        before.set(w, w.state);
        const inside = edges.some((e) => new Path(e.points).project(w.x, w.z).distance < 5);
        // The far ends of these roads are the end of the map, where people walk around the end.
        if (inside && w.state !== 'crossing' && Math.hypot(w.x - 200, w.z - 200) < 90) onRoad++;
      }
    }
    expect(sim.walkers).toHaveLength(40);
    expect(crossed).toBeGreaterThan(20);
    expect([startedAtGreen, onRoad]).toEqual([0, 0]);
  }, 30_000);

  it.each(cities)('stay off the carriageways of %s except on crossings', (id) => {
    const blocks = generated(id);
    const graph = graphOf(...blocks);
    const index = blocks.map((b) => new RoadIndex(b, b.roads.filter(hasTraffic)));
    const isOnRoad = (x: number, z: number): boolean =>
      index.some((i) => {
        const hit = i.nearest(x, z, 15);
        return hit !== null && hit.distance < hit.road.width / 2 - 0.2;
      });
    const pavements = new Pavements();
    const random = createRandom(9);
    const sim = new WalkerSim(random, pavements, () => {});
    const player: PlayerBox = { ...FAR_AWAY, halfLength: 2.15, halfWidth: 0.9 };
    const scene = (time: number): WalkerSurroundings => ({ ...around(time), playerBox: player, cars: [], isWalled: () => false, isOnRoad });
    const edges = [...graph.edges.values()].filter((e) => isWalkable(e) && e.length > 5);
    for (let i = 0; i < 400; i++) sim.spawn(pavements.of(edges[Math.floor(random() * edges.length)]!)[i % 2]!, random(), scene(0));
    const start = sim.walkers.length;
    let checks = 0, wrong = 0;
    for (let i = 0; i < 60 * 60; i++) {
      sim.step(FIXED_DT, scene(i * FIXED_DT));
      if (i % 60 !== 0) continue;
      for (const w of sim.walkers) {
        checks++;
        if (w.state !== 'crossing' && isOnRoad(w.x, w.z)) wrong++;
      }
    }
    expect(start).toBeGreaterThan(150);
    expect(sim.walkers.length).toBeGreaterThan(start * 0.95);
    expect(wrong / checks).toBeLessThan(0.01);
  }, 60_000);

  it('do not step in front of a car', () => {
    const { cars, graph } = setup(junction([{ width: 7, lanes: 2 }]));
    const arm = graph.nodes.get(0)!.arms[0]!;
    expect(crossingRule(arm)).toBe('gap');
    expect(cars.cars).toHaveLength(0);
    expect(crossingRule(graph.nodes.get(0)!.arms[1]!)).toBeNull();
  });

  it('jump aside for the player, or fall and get up again', () => {
    const { sim, scene, edges, pavements, events } = setup(junction());
    const w = sim.spawn(pavements.of(edges[1]!)[1]!, 0.5, scene(0))!;
    const fast = { x: w.x - 9, z: w.z, heading: Math.PI / 2, vx: 14, vz: 0, halfLength: 2.15, halfWidth: 0.9 };
    for (let i = 0; i < 12; i++) sim.step(FIXED_DT, scene(0, { playerBox: { ...fast, x: fast.x + i * 0.02 } }));
    expect(Math.hypot(w.offX, w.offZ)).toBeGreaterThan(0.5);
    expect(events[0]!.kind).toBe('scream');
    sim.step(FIXED_DT, scene(0, { playerBox: { ...fast, x: w.x - 1, z: w.z } }));
    expect(w.state).toBe('down');
    for (let i = 0; i < 60 * 12; i++) sim.step(FIXED_DT, scene(0));
    expect(w.state).not.toBe('down');
    expect(Math.hypot(w.offX, w.offZ)).toBeLessThan(0.01);
  });

  it('are given way by cars', () => {
    const lanes = graphOf(block([road([0, 100, 500, 100], 1, 2)]));
    const lane = lanesOf([...lanes.edges.values()][0]!)[0][0]!;
    const sim = new CarSim(createRandom(2), () => {});
    const car = sim.spawn(lane, 100)!;
    const person: Obstacle = { x: 150, z: 96, radius: 0.35, vx: 0, vz: 1.3 };
    for (let i = 0; i < 60 * 4; i++) {
      const t = i * FIXED_DT;
      sim.step(FIXED_DT, around(t, { obstacles: [{ ...person, z: Math.min(person.z + 1.3 * t, 101.5) }] }));
      expect(car.x).toBeLessThan(148.2);
    }
  });
});

describe('crashes', () => {
  it('push the other car away, which then drives on', async () => {
    const rapier = await loadRapier();
    const physics = createPhysicsWorld(rapier, { minX: -512, minZ: -512, maxX: 512, maxZ: 512 });
    const lane = lanesOf([...graphOf(block([road([0, 100, 500, 100], 1, 2)])).edges.values()][0]!)[0][1]!;
    const sim = new CarSim(createRandom(4), () => {});
    const car = sim.spawn(lane, 100, false)!;
    const bodies = new CarBodies(rapier, physics, sim, () => {});
    const hitter = physics.createRigidBody(rapier.RigidBodyDesc.dynamic().setTranslation(80, 0.7, lane.path.points[1]!).setLinvel(15, 0, 0));
    physics.createCollider(rapier.ColliderDesc.cuboid(2.15, 0.6, 0.9).setMass(1250).setFriction(0.2), hitter);
    let far = 0, loose = false, lowest = 0;
    for (let i = 0; i < 60 * 40; i++) {
      const p = hitter.translation(), v = hitter.linvel();
      const player: PlayerBox = { x: p.x, z: p.z, heading: Math.PI / 2, vx: v.x, vz: v.z, halfLength: 2.15, halfWidth: 0.9 };
      // The driver behind the wheel leaves after a while.
      if (i === 60 * 8) hitter.setTranslation({ x: -300, y: 0.7, z: -300 }, true);
      // Keep the test car from driving off before it is hit.
      if (!loose) car.speed = 0;
      sim.step(FIXED_DT, around(i * FIXED_DT, { player }));
      bodies.beforeStep(player, FIXED_DT);
      physics.step();
      bodies.afterStep();
      if (car.mode === 'loose') {
        loose = true;
        far = Math.max(far, car.x - 100);
        lowest = Math.min(lowest, car.now.y);
      }
    }
    expect(loose).toBe(true);
    expect(far).toBeGreaterThan(1.5);
    expect(far).toBeLessThan(40);
    expect(lowest).toBeGreaterThan(-0.05);
    expect(hitter.linvel().x).toBeLessThan(15);
    expect(car.mode).toBe('driving');
    bodies.dispose();
    physics.free();
  });
});

describe('numbers of cars and people', () => {
  it('follow the hour and the weather', () => {
    const dry = { rain: 0, dust: 0 };
    expect(wantedCars(60, 8, dry)).toBe(60);
    expect(wantedCars(60, 3, dry)).toBe(12);
    expect(wantedWalkers(80, 12, dry)).toBe(80);
    expect(wantedWalkers(80, 12, { rain: 1, dust: 0 })).toBe(20);
    expect(wantedWalkers(80, 3, dry)).toBeLessThan(5);
  });
});
