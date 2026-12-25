import { describe, expect, it } from 'vitest';
import type { Building, Road } from '@game/web/contracts/block';
import {
  AreaKind,
  BuildingKind,
  HeightSource,
  NO_NODE,
  PointKind,
  RoadClass,
} from '@game/web/contracts/block';
import { decodeBlock, encodeBlock } from '@game/web/contracts/blockCodec';
import type { CityConfig } from '@game/web/contracts/city';
import { createProjection, signedArea } from '@game/web/contracts/geo';
import type { Footprint } from '../src/convert/buildCity';
import { buildCity } from '../src/convert/buildCity';
import type { OsmMember, OsmNode, OsmRelation, OsmWay, Tags } from '../src/osm/types';
import { findProblems } from './cityRules';

const city: CityConfig = {
  id: 'test',
  name: 'Test',
  order: 1,
  hidden: true,
  center: { lat: 40, lon: 65 },
  bounds: { minX: -512, minZ: -512, maxX: 512, maxZ: 512 },
  spawns: [{ id: 'a', name: 'A', lat: 40, lon: 65 }],
  races: [],
};
const { toLatLon } = createProjection(city.center);
type XZ = readonly [number, number];

/** Draws a map in metres. A position used twice is the same node. */
class Draw {
  readonly nodes = new Map<number, OsmNode>();
  readonly ways = new Map<number, OsmWay>();
  readonly relations = new Map<number, OsmRelation>();
  readonly #ids = new Map<string, number>();

  node([x, z]: XZ, tags: Tags = {}): number {
    const key = `${x},${z}`;
    const id = this.#ids.get(key) ?? this.#ids.size + 1;
    this.#ids.set(key, id);
    this.nodes.set(id, { id, ...toLatLon({ x, z }), tags: { ...this.nodes.get(id)?.tags, ...tags } });
    return id;
  }
  way(points: readonly XZ[], tags: Tags): number {
    const id = this.ways.size + 1;
    this.ways.set(id, { id, refs: points.map((p) => this.node(p)), tags });
    return id;
  }
  rect(x0: number, z0: number, x1: number, z1: number, tags: Tags): number {
    return this.way(
      [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
        [x0, z0],
      ],
      tags,
    );
  }
  relation(members: OsmMember[], tags: Tags): void {
    const id = this.relations.size + 1;
    this.relations.set(id, { id, members, tags });
  }
  build(footprints: Footprint[] = []) {
    // Every map needs a street for the spawn. It is far from everything else.
    this.way(
      [
        [-500, 500],
        [-400, 500],
      ],
      { highway: 'residential', name: 'Spawn' },
    );
    const { output, report } = buildCity(
      city,
      { timestamp: '2026-01-01T00:00:00.000Z', ...this },
      footprints,
    );
    // Through the codec, as the game sees it.
    const blocks = output.blocks.map((b) => decodeBlock(encodeBlock(b)));
    expect(findProblems(blocks)).toEqual([]);
    const roads = blocks.flatMap((b) => b.roads).filter((r) => r.name !== 'Spawn');
    return {
      blocks,
      roads,
      buildings: blocks.flatMap((b) => b.buildings),
      areas: blocks.flatMap((b) => b.areas),
      points: blocks.flatMap((b) => b.points),
      output,
      report,
    };
  }
}

const square = (x0: number, z0: number, x1: number, z1: number): Footprint => [
  [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ].map(([x, z]) => toLatLon({ x: x!, z: z! })),
];
const area = (b: Building): number => Math.abs(b.rings.reduce((sum, r) => sum + signedArea(r), 0));
const lengthOf = (roads: readonly Road[]): number =>
  roads.reduce((sum, { points: p }) => {
    for (let i = 2; i < p.length; i += 2) sum += Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!);
    return sum;
  }, 0);

describe('roads', () => {
  it('cuts at borders and gives the cut one id in both blocks', () => {
    const map = new Draw();
    map.way(
      [
        [-100, 40],
        [100, 40],
      ],
      { highway: 'primary' },
    );
    const { roads, blocks } = map.build();
    expect(roads).toHaveLength(2);
    expect(roads[0]!.endNode).toBe(roads[1]!.startNode);
    expect(blocks.filter((b) => b.roads.some((r) => r.class === RoadClass.Primary))).toHaveLength(2);
  });

  it('cuts a diagonal through the corner of four blocks without losing length', () => {
    for (const dx of [0, 0.01, 0.03, 5]) {
      const map = new Draw();
      map.way(
        [
          [-100 + dx, -100],
          [100 + dx, 100],
        ],
        { highway: 'primary' },
      );
      const { roads } = map.build();
      expect(lengthOf(roads)).toBeCloseTo(200 * Math.SQRT2, 0);
      for (let i = 1; i < roads.length; i++) {
        const ends = roads.flatMap((r) => [r.startNode, r.endNode]);
        expect(ends.filter((n, k) => ends.indexOf(n) !== k)).toHaveLength(roads.length - 1);
      }
    }
  });

  it('keeps a road that lies on a border', () => {
    const map = new Draw();
    map.way(
      [
        [0, 10],
        [0, 200],
      ],
      { highway: 'primary' },
    );
    expect(lengthOf(map.build().roads)).toBeCloseTo(190, 1);
  });

  it('splits at junctions, signals and crossings, not at bends', () => {
    const map = new Draw();
    map.way(
      [
        [10, 10],
        [50, 12],
        [100, 10],
        [150, 10],
        [200, 10],
      ],
      { highway: 'secondary' },
    );
    map.way(
      [
        [100, 10],
        [100, 90],
      ],
      { highway: 'residential' },
    );
    map.node([150, 10], { highway: 'traffic_signals' });
    const { roads, points } = map.build();
    expect(roads.filter((r) => r.class === RoadClass.Secondary)).toHaveLength(3);
    const signal = points.find((p) => p.kind === PointKind.TrafficSignal)!;
    expect(signal.node).not.toBe(NO_NODE);
    expect(roads.filter((r) => [r.startNode, r.endNode].includes(signal.node))).toHaveLength(2);
    expect(signal.heading).toBeCloseTo(Math.PI / 2, 1);
  });

  it('keeps the graph whole when two nodes round to one place', () => {
    const map = new Draw();
    map.way(
      [
        [10, 10],
        [50, 10],
      ],
      { highway: 'residential' },
    );
    map.way(
      [
        [50, 10],
        [50.004, 10],
      ],
      { highway: 'residential' },
    );
    map.way(
      [
        [50.004, 10],
        [90, 10],
      ],
      { highway: 'residential' },
    );
    const { roads, report } = map.build();
    expect(roads).toHaveLength(2);
    expect(roads[0]!.endNode).toBe(roads[1]!.startNode);
    expect(report.connected).toBeGreaterThan(0.4);
  });

  it('leaves no sliver of road beside a border or between two close nodes', () => {
    const map = new Draw();
    map.way(
      [
        [40, 100],
        [40, 0.06],
        [40, -80],
      ],
      { highway: 'secondary' },
    );
    map.way(
      [
        [40, 0.06],
        [90, 0.3],
        [90.3, 0.3],
        [90.3, 60],
      ],
      { highway: 'residential' },
    );
    map.node([40, 0.06], { highway: 'traffic_signals' });
    const { roads, points } = map.build();
    expect(roads).toHaveLength(4);
    for (const r of roads) expect(lengthOf([r])).toBeGreaterThan(40);
    expect(points[0]).toMatchObject({ kind: PointKind.TrafficSignal, z: 0 });
    expect(points[0]!.node).not.toBe(NO_NODE);
  });

  it('turns oneway=-1 around and reads lanes, width and speed', () => {
    const map = new Draw();
    map.way(
      [
        [10, 10],
        [90, 10],
      ],
      { highway: 'primary', oneway: '-1', lanes: '3', maxspeed: '70', width: '11,5' },
    );
    const [road] = map.build().roads;
    expect(road).toMatchObject({ oneway: true, lanes: 3, width: 11.5, speedLimit: 70 });
    expect(road!.points[0]).toBeGreaterThan(road!.points[2]!);
  });

  it('drops roads outside the bounds', () => {
    const map = new Draw();
    map.way(
      [
        [500, 10],
        [700, 10],
      ],
      { highway: 'primary' },
    );
    expect(lengthOf(map.build().roads)).toBeCloseTo(12, 1);
  });
});

describe('buildings', () => {
  it('takes the height from the tag, then the levels, then the kind', () => {
    const map = new Draw();
    map.rect(10, 10, 30, 30, { building: 'yes', height: '21 m', 'building:levels': '3' });
    map.rect(40, 10, 60, 30, { building: 'yes', 'building:levels': '9' });
    map.rect(70, 10, 90, 30, { building: 'school' });
    const { buildings } = map.build();
    expect(buildings.map((b) => b.heightSource)).toEqual([
      HeightSource.Tag,
      HeightSource.Levels,
      HeightSource.Estimate,
    ]);
    expect(buildings.slice(0, 2).map((b) => b.height)).toEqual([21, 28.8]);
    expect(buildings[2]!.kind).toBe(BuildingKind.School);
  });

  it('never cuts at a border and belongs to the block of its centre', () => {
    const map = new Draw();
    map.rect(-10, 10, 40, 40, { building: 'yes' });
    const { blocks, buildings } = map.build();
    expect(buildings).toHaveLength(1);
    expect(area(buildings[0]!)).toBeCloseTo(1500, 0);
    expect(blocks.find((b) => b.buildings.length > 0)).toMatchObject({ bx: 0, bz: 0 });
  });

  it('joins a multipolygon from open ways and keeps its courtyard', () => {
    const map = new Draw();
    const a = map.way(
      [
        [10, 10],
        [60, 10],
        [60, 60],
      ],
      {},
    );
    const b = map.way(
      [
        [10, 10],
        [10, 60],
        [60, 60],
      ],
      {},
    );
    const hole = map.rect(20, 20, 50, 50, {});
    const member = (ref: number, role: string): OsmMember => ({ type: 'way', ref, role });
    map.relation([member(a, 'outer'), member(b, 'outer'), member(hole, 'inner')], {
      type: 'multipolygon',
      building: 'yes',
    });
    const { buildings } = map.build();
    expect(buildings[0]!.rings).toHaveLength(2);
    expect(area(buildings[0]!)).toBeCloseTo(1600, 0);
  });

  it('uses the parts instead of the outline when they cover it', () => {
    const map = new Draw();
    map.rect(10, 10, 50, 30, { building: 'office', height: '30' });
    map.rect(10, 10, 30, 30, { 'building:part': 'yes', height: '50' });
    map.rect(30, 10, 50, 30, { 'building:part': 'yes' });
    const { buildings } = map.build();
    expect(buildings.map((b) => b.height).sort()).toEqual([30, 50]);
    expect(buildings.every((b) => b.kind === BuildingKind.Office)).toBe(true);
  });

  it('opens a passage where a street goes through', () => {
    const map = new Draw();
    map.rect(10, 10, 60, 25, { building: 'apartments', height: '15' });
    map.way(
      [
        [35, -20],
        [35, 60],
      ],
      { highway: 'service', tunnel: 'building_passage' },
    );
    const { buildings, report } = map.build();
    expect(report.buildings.passages).toBe(1);
    expect(buildings.filter((b) => b.minHeight === 4.5)).toHaveLength(1);
    expect(buildings.filter((b) => b.minHeight === 0)).toHaveLength(2);
    expect(buildings.reduce((sum, b) => sum + area(b), 0)).toBeCloseTo(750, -1);
  });

  it('lets cars under a canopy', () => {
    const map = new Draw();
    map.rect(10, 10, 30, 30, { building: 'roof' });
    map.way(
      [
        [0, 20],
        [40, 20],
      ],
      { highway: 'service' },
    );
    expect(map.build().buildings[0]!.minHeight).toBeGreaterThanOrEqual(4.5);
  });
});

describe('satellite footprints', () => {
  it('fill gaps, never repeat an OSM building and never block a road', () => {
    const map = new Draw();
    map.rect(10, 10, 30, 30, { building: 'yes' });
    map.way(
      [
        [100, 0],
        [100, 200],
      ],
      { highway: 'residential' },
    );
    const { buildings, output, report } = map.build([
      square(13, 12, 33, 32), // The OSM building again, shifted
      square(40, 10, 60, 30), // New
      square(90, 50, 110, 70), // In the middle of the street
      square(102, 100, 122, 120), // One metre of it is on the street
    ]);
    expect(buildings).toHaveLength(3);
    expect(report.buildings).toMatchObject({ osm: 1, footprints: 2, trimmed: 1, dropped: 1 });
    expect(output.attribution).toHaveLength(2);
  });

  it('are not believed where a footpath crosses them', () => {
    const map = new Draw();
    map.way(
      [
        [0, 20],
        [200, 20],
      ],
      { highway: 'footway' },
    );
    const { buildings } = map.build([square(40, 10, 60, 30), square(100, 21, 120, 40)]);
    expect(buildings).toHaveLength(1);
  });
});

describe('ground', () => {
  it('cuts areas at borders and puts small ones over large ones', () => {
    const map = new Draw();
    map.rect(20, 20, 40, 40, { leisure: 'pitch' });
    map.rect(-100, -100, 100, 100, { leisure: 'park', name: 'Park', 'name:uz': "Bog'" });
    const { areas, blocks } = map.build();
    expect(areas.filter((a) => a.kind === AreaKind.Park && a.name === "Bog'")).toHaveLength(4);
    expect(blocks.find((b) => b.bx === 0 && b.bz === 0)!.areas.map((a) => a.kind)).toEqual([
      AreaKind.Park,
      AreaKind.Sports,
    ]);
  });

  it('widens a canal drawn as a line, but not where its banks are mapped', () => {
    const map = new Draw();
    map.rect(10, 10, 100, 30, { natural: 'water' });
    map.way(
      [
        [10, 20],
        [200, 20],
      ],
      { waterway: 'canal' },
    );
    const { areas } = map.build();
    const total = areas.reduce((sum, a) => sum + Math.abs(a.rings.reduce((n, r) => n + signedArea(r), 0)), 0);
    expect(total).toBeCloseTo(90 * 20 + 100 * 8 + 50, -1); // 50: both round ends;
  });

  it('plants a tree row', () => {
    const map = new Draw();
    map.way(
      [
        [10, 10],
        [34, 10],
        [34, 26],
      ],
      { natural: 'tree_row' },
    );
    expect(map.build().points.filter((p) => p.kind === PointKind.Tree)).toHaveLength(5);
  });
});

it('puts the spawn in the right-hand lane of a street that leads somewhere', () => {
  const map = new Draw();
  map.way(
    [
      [20, 5],
      [25, 5],
    ],
    { highway: 'residential' },
  ); // Nearest, but leads nowhere
  map.way(
    [
      [-400, 40],
      [400, 40],
    ],
    { highway: 'secondary', width: '12' },
  );
  const { output } = map.build();
  expect(output.spawns).toEqual([{ id: 'a', name: 'A', x: 0, z: 43, heading: Math.PI / 2 }]);
});
