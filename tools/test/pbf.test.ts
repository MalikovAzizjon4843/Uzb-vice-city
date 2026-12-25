import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { extractBox } from '../src/osm/extract';

// A small protobuf writer, enough to make a file like those from Geofabrik.
type Bytes = number[];
const varint = (v: number): Bytes => {
  const out: Bytes = [];
  for (; v >= 128; v = Math.floor(v / 128)) out.push((v % 128) + 128);
  return [...out, v];
};
const zigzag = (v: number): Bytes => varint(v < 0 ? -2 * v - 1 : 2 * v);
const number = (field: number, v: number): Bytes => [...varint(field * 8), ...varint(v)];
const bytes = (field: number, v: Iterable<number>): Bytes => {
  const body = [...v];
  return [...varint(field * 8 + 2), ...varint(body.length), ...body];
};
const text = (field: number, v: string): Bytes => bytes(field, new TextEncoder().encode(v));
const delta = (values: number[]): Bytes => values.flatMap((v, i) => zigzag(v - (values[i - 1] ?? 0)));

function blob(type: string, content: Bytes): Buffer {
  const raw = Buffer.from(content);
  const body = [...number(2, raw.length), ...bytes(3, deflateSync(raw))];
  const header = Buffer.from([...text(1, type), ...number(3, body.length)]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(header.length);
  return Buffer.concat([size, header, Buffer.from(body)]);
}
const block = (strings: string[], group: Bytes): Buffer =>
  blob('OSMData', [
    ...bytes(
      1,
      strings.flatMap((s) => text(1, s)),
    ),
    ...bytes(2, group),
  ]);

const BIG_ID = 12_345_678_901;
let dir: string;
let file: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pbf-'));
  file = join(dir, 'test.osm.pbf');
  const nodes = bytes(2, [
    ...bytes(1, delta([1, 2, 3, BIG_ID])),
    ...bytes(8, delta([400_000_000, 400_010_000, 410_000_000, -100_000_000])),
    ...bytes(9, delta([650_000_000, 650_010_000, 660_000_000, -200_000_000])),
    ...bytes(10, [0, 1, 2, 0, 0, 0]),
  ]);
  const way = (id: number, refs: number[], tags: Bytes = []): Bytes =>
    bytes(3, [...number(1, id), ...tags, ...bytes(8, delta(refs))]);
  const relation = bytes(4, [
    ...number(1, 7),
    ...bytes(2, [1]),
    ...bytes(3, [2]),
    ...bytes(8, [3, 3]),
    ...bytes(9, delta([10, 12])),
    ...bytes(10, [1, 1]),
  ]);
  await writeFile(
    file,
    Buffer.concat([
      blob('OSMHeader', [
        ...text(4, 'OsmSchema-V0.6'),
        ...text(4, 'DenseNodes'),
        ...number(32, 1_767_225_600),
      ]),
      block(['', 'highway', 'crossing'], nodes),
      block(
        ['', 'name', 'Bog‘'],
        [
          ...way(10, [2, 3], [...bytes(2, [1]), ...bytes(3, [2])]),
          ...way(11, [3, BIG_ID]),
          ...way(12, [3, BIG_ID]),
        ],
      ),
      block(['', 'type', 'multipolygon', 'outer'], relation),
    ]),
  );
});
afterAll(() => rm(dir, { recursive: true, force: true }));

it('reads what touches the box, whole', async () => {
  const data = await extractBox(file, { south: 39.9, north: 40.1, west: 64.9, east: 65.1 });
  expect(data.timestamp).toBe('2026-01-01T00:00:00.000Z');
  expect([...data.ways.keys()].sort()).toEqual([10, 12]);
  expect(data.ways.get(10)).toEqual({ id: 10, refs: [2, 3], tags: { name: 'Bog‘' } });
  expect(data.relations.get(7)!.members).toEqual([
    { type: 'way', ref: 10, role: 'outer' },
    { type: 'way', ref: 12, role: 'outer' },
  ]);
  expect([...data.nodes.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, BIG_ID]);
  expect(data.nodes.get(2)!.tags).toEqual({ highway: 'crossing' });
  const far = data.nodes.get(BIG_ID)!;
  expect(far.lat).toBeCloseTo(-10, 7);
  expect(far.lon).toBeCloseTo(-20, 7);
});

it('rejects a file that was cut off', async () => {
  const cut = join(dir, 'cut.osm.pbf');
  await writeFile(cut, (await readFile(file)).subarray(0, -5));
  await expect(extractBox(cut, { south: 0, north: 1, west: 0, east: 1 })).rejects.toThrow('truncated');
});
