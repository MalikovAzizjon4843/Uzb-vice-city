import { describe, expect, it } from 'vitest';
import type { BlockData } from '../src/contracts';
import {
  BLOCK_FORMAT_VERSION,
  BLOCK_SIZE,
  BuildingKind,
  HeightSource,
  NO_NODE,
  PointKind,
  RoadClass,
  RoofShape,
  AreaKind,
  assertManifest,
  blockIndexAt,
  blockUrl,
  collisionGroups,
  createProjection,
  decodeBlock,
  encodeBlock,
  headingOf,
  isDrivable,
  listBlocks,
  orientRing,
  parseCityConfig,
  signedArea,
  snapToGrid,
} from '../src/contracts';

const outer = orientRing([-10, 5, 30, 5, 30, 25, -10, 25], 'outer');
const hole = orientRing([0, 10, 10, 10, 10, 20, 0, 20], 'hole');

const block: BlockData = {
  bx: -2,
  bz: 1,
  buildings: [
    {
      seed: 0xdeadbeef,
      kind: BuildingKind.Mosque,
      roof: RoofShape.Dome,
      heightSource: HeightSource.Tag,
      height: 21.4,
      minHeight: 3.2,
      name: "Ko'kaldosh",
      rings: [outer, hole],
    },
  ],
  roads: [
    {
      class: RoadClass.Primary,
      oneway: true,
      bridge: false,
      tunnel: true,
      roundabout: false,
      unpaved: true,
      lanes: 6,
      layer: -1,
      width: 21.55,
      speedLimit: 70,
      name: 'Навоий',
      startNode: 7,
      endNode: 0xfffffffe,
      points: [0, 100.5, 256.03125, 90, 512, 80],
    },
  ],
  areas: [{ kind: AreaKind.Water, name: '', rings: [outer] }],
  points: [{ kind: PointKind.TrafficSignal, x: 1.5, z: 511, heading: Math.PI / 2, node: NO_NODE }],
};

describe('block codec', () => {
  it('returns exactly what was stored', () => {
    expect(decodeBlock(encodeBlock(block))).toEqual(block);
  });

  it('decodes a view that does not start at offset 0', () => {
    const bytes = encodeBlock(block);
    const padded = new Uint8Array(bytes.length + 3);
    padded.set(bytes, 3);
    expect(decodeBlock(padded.subarray(3))).toEqual(block);
  });

  it('survives blocks larger than the initial buffer', () => {
    const big = { ...block, roads: Array.from({ length: 500 }, () => block.roads[0]!) };
    expect(decodeBlock(encodeBlock(big))).toEqual(big);
  });

  it('skips sections it does not know', () => {
    const bytes = encodeBlock(block);
    // Turn the points section (fifth entry) into an unknown one.
    new DataView(bytes.buffer).setUint32(16 + 4 * 16, 999, true);
    expect(decodeBlock(bytes)).toEqual({ ...block, points: [] });
  });

  it('rejects foreign, truncated and newer files', () => {
    const bytes = encodeBlock(block);
    expect(() => decodeBlock(new Uint8Array(40))).toThrow('Not a block file');
    expect(() => decodeBlock(new Uint8Array(3))).toThrow('Not a block file');
    for (const cut of [17, 60, bytes.length - 1]) {
      expect(() => decodeBlock(bytes.slice(0, cut))).toThrow('truncated');
    }
    const newer = bytes.slice();
    newer[4] = BLOCK_FORMAT_VERSION + 1;
    expect(() => decodeBlock(newer)).toThrow('not supported');
  });

  it('refuses data that breaks the contract', () => {
    const building = block.buildings[0]!;
    const road = block.roads[0]!;
    const encode = (part: Partial<BlockData>) => () => encodeBlock({ ...block, ...part });
    expect(encode({ buildings: [{ ...building, rings: [[...hole]] }] })).toThrow('orientation');
    expect(encode({ buildings: [{ ...building, height: 3 }] })).toThrow('minHeight');
    expect(encode({ buildings: [{ ...building, rings: [outer.map((v) => v * 100)] }] })).toThrow('fit');
    expect(encode({ roads: [{ ...road, points: [0, 0, 513, 0] }] })).toThrow('border');
  });
});

describe('geometry', () => {
  it('has the origin in the centre, +X east and -Z north', () => {
    const center = { lat: 41.3111, lon: 69.2797 };
    const p = createProjection(center);
    expect(p.toWorld(center)).toEqual({ x: 0, z: 0 });
    const ne = p.toWorld({ lat: 41.3211, lon: 69.2897 });
    // Independent reference: WGS84 degree lengths at 41.31 N are 111 054 m and 83 743 m.
    expect(ne.z).toBeCloseTo(-1110.6, 0);
    expect(ne.x).toBeCloseTo(837.4, 0);
    const back = p.toLatLon(ne);
    expect(back.lat).toBeCloseTo(41.3211, 9);
    expect(back.lon).toBeCloseTo(69.2897, 9);
  });

  it('indexes blocks by their minimum corner', () => {
    expect(blockIndexAt(0, 0)).toEqual({ bx: 0, bz: 0 });
    expect(blockIndexAt(-0.01, 512)).toEqual({ bx: -1, bz: 1 });
  });

  it('decodes a shared border point to the same place in both blocks', () => {
    const z = snapToGrid(123.4567);
    const west = { ...block, bx: -1, bz: 0, roads: [{ ...block.roads[0]!, points: [500, z, 512, z] }] };
    const east = { ...block, bx: 0, bz: 0, roads: [{ ...block.roads[0]!, points: [0, z, 20, z] }] };
    const a = decodeBlock(encodeBlock(west)).roads[0]!.points;
    const b = decodeBlock(encodeBlock(east)).roads[0]!.points;
    expect([-1 * BLOCK_SIZE + a[2]!, a[3]]).toEqual([b[0], b[1]]);
  });

  it('measures headings clockwise from north', () => {
    expect(headingOf(0, -1)).toBeCloseTo(0);
    expect(headingOf(1, 0)).toBeCloseTo(Math.PI / 2);
    expect(headingOf(0, 1)).toBeCloseTo(Math.PI);
    expect(headingOf(-1, 0)).toBeCloseTo(Math.PI * 1.5);
  });

  it('orients rings', () => {
    // North-west, south-west, south-east: counter-clockwise from above.
    expect(signedArea([0, 0, 0, 10, 10, 10])).toBeLessThan(0);
    expect(signedArea(outer)).toBeLessThan(0);
    expect(signedArea(hole)).toBeGreaterThan(0);
  });
});

describe('city config', () => {
  const valid = {
    id: 'demo',
    name: 'Demo',
    order: 1,
    center: { lat: 1, lon: 2 },
    bounds: { minX: -1024, minZ: -1024, maxX: 1024, maxZ: 1024 },
    spawns: [{ id: 'a', name: 'A', lat: 1, lon: 2 }],
    races: [],
  };

  it('accepts a valid city and lists its blocks', () => {
    const city = parseCityConfig(valid);
    expect(city.hidden).toBe(false);
    const blocks = listBlocks(city.bounds);
    expect(blocks).toHaveLength(16);
    expect(blocks[0]).toEqual({ bx: -2, bz: -2 });
    expect(blocks[15]).toEqual({ bx: 1, bz: 1 });
  });

  it.each([
    [{ id: '../x' }, 'id'],
    [{ bounds: { ...valid.bounds, maxX: 1000 } }, 'bounds.maxX'],
    [{ spawns: [] }, 'spawns'],
    [{ spawns: [valid.spawns[0], valid.spawns[0]] }, 'repeated'],
    [{ center: { lat: '41', lon: 2 } }, 'center.lat'],
    [{ races: [{ id: 'r', name: 'R', laps: 0, checkpoints: [] }] }, 'races[0].laps'],
  ])('names the wrong field in %j', (change, message) => {
    expect(() => parseCityConfig({ ...valid, ...change })).toThrow(message);
  });
});

describe('manifest and rules', () => {
  const manifest = {
    cityId: 'demo',
    formatVersion: BLOCK_FORMAT_VERSION,
    sourceDate: '2026-01-01',
    attribution: [],
    blocks: [],
    spawns: [],
  };

  it('rejects a manifest for another city or format', () => {
    expect(assertManifest(manifest, 'demo')).toBe(manifest);
    expect(() => assertManifest(manifest, 'other')).toThrow('belongs to demo');
    expect(() => assertManifest({ ...manifest, formatVersion: 99 }, 'demo')).toThrow('converter');
    expect(() => assertManifest(null, 'demo')).toThrow('malformed');
  });

  it('builds block URLs', () => {
    expect(blockUrl('/', 'demo', { bx: -2, bz: 1, bytes: 1, hash: 'ab' })).toBe(
      '/cities/demo/blocks/-2_1.bin?v=ab',
    );
  });

  it('packs collision groups as unsigned 32-bit', () => {
    expect(collisionGroups(0xffff, 0x0004)).toBe(0xffff0004);
  });

  it('keeps cars off footways and rails', () => {
    expect(isDrivable(RoadClass.Residential)).toBe(true);
    expect(isDrivable(RoadClass.Footway)).toBe(false);
    expect(isDrivable(RoadClass.Tram)).toBe(false);
  });
});
