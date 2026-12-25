import type { Area, BlockData, Building, MapPoint, Road } from './block';
import { BLOCK_FORMAT_VERSION } from './block';
import type { FlatPoints } from './geo';
import { signedArea } from './geo';
import { BLOCK_SIZE, COORD_SCALE } from './units';

/** "CBLK" read as a little-endian u32. */
const MAGIC = 0x4b4c4243;
const HEADER_BYTES = 16;
const SECTION_ENTRY_BYTES = 16;

export const SectionId = { Strings: 1, Buildings: 2, Roads: 3, Areas: 4, Points: 5 } as const;

const NO_STRING = 0xffff;
const ROAD_FLAGS = { oneway: 1, bridge: 2, tunnel: 4, roundabout: 8, unpaved: 16 } as const;

export class BlockFormatError extends Error {
  override readonly name = 'BlockFormatError';
}

export function encodeBlock(block: BlockData): Uint8Array<ArrayBuffer> {
  const strings = new StringTable();
  const buildings = new Writer();
  for (const b of block.buildings) writeBuilding(buildings, strings, b);
  const roads = new Writer();
  for (const r of block.roads) writeRoad(roads, strings, r);
  const areas = new Writer();
  for (const a of block.areas) writeArea(areas, strings, a);
  const points = new Writer();
  for (const p of block.points) writePoint(points, p);
  const text = new Writer();
  for (const s of strings.values) text.text(s);

  const sections = [
    { id: SectionId.Strings, count: strings.values.length, body: text },
    { id: SectionId.Buildings, count: block.buildings.length, body: buildings },
    { id: SectionId.Roads, count: block.roads.length, body: roads },
    { id: SectionId.Areas, count: block.areas.length, body: areas },
    { id: SectionId.Points, count: block.points.length, body: points },
  ];

  const out = new Writer();
  out.u32(MAGIC);
  out.u16(BLOCK_FORMAT_VERSION);
  out.u16(sections.length);
  out.i32(block.bx);
  out.i32(block.bz);
  let offset = HEADER_BYTES + sections.length * SECTION_ENTRY_BYTES;
  for (const s of sections) {
    out.u32(s.id);
    out.u32(offset);
    out.u32(s.body.length);
    out.u32(s.count);
    offset += s.body.length;
  }
  for (const s of sections) out.bytes(s.body.finish());
  return out.finish();
}

export function decodeBlock(data: ArrayBuffer | Uint8Array<ArrayBuffer>): BlockData {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  try {
    return decode(bytes);
  } catch (error) {
    // DataView reports reads past the end as RangeError.
    if (error instanceof RangeError) throw new BlockFormatError('Block file is truncated');
    throw error;
  }
}

function decode(bytes: Uint8Array<ArrayBuffer>): BlockData {
  const head = new Reader(bytes);
  if (bytes.length < HEADER_BYTES || head.u32() !== MAGIC) throw new BlockFormatError('Not a block file');
  const version = head.u16();
  if (version !== BLOCK_FORMAT_VERSION) {
    throw new BlockFormatError(`Block format ${version} is not supported, expected ${BLOCK_FORMAT_VERSION}`);
  }
  const sectionCount = head.u16();
  const bx = head.i32();
  const bz = head.i32();

  const sections = new Map<number, { reader: Reader; count: number }>();
  for (let i = 0; i < sectionCount; i++) {
    const id = head.u32();
    const offset = head.u32();
    const length = head.u32();
    const count = head.u32();
    if (offset + length > bytes.length) throw new BlockFormatError('Block file is truncated');
    // Sections with an unknown id stay in the map unread: a newer converter may add them.
    sections.set(id, { reader: new Reader(bytes.subarray(offset, offset + length)), count });
  }
  const read = <T>(id: number, item: (r: Reader) => T): T[] => {
    const section = sections.get(id);
    if (!section) return [];
    const out: T[] = [];
    for (let i = 0; i < section.count; i++) out.push(item(section.reader));
    return out;
  };

  const strings = read(SectionId.Strings, (r) => r.text());
  const nameAt = (index: number): string => (index === NO_STRING ? '' : (strings[index] ?? ''));
  return {
    bx,
    bz,
    buildings: read(SectionId.Buildings, (r) => readBuilding(r, nameAt)),
    roads: read(SectionId.Roads, (r) => readRoad(r, nameAt)),
    areas: read(SectionId.Areas, (r) => readArea(r, nameAt)),
    points: read(SectionId.Points, readPoint),
  };
}

type NameAt = (index: number) => string;

function writeBuilding(w: Writer, strings: StringTable, b: Building): void {
  if (b.height <= b.minHeight) throw new BlockFormatError('Building height must be above minHeight');
  w.u32(b.seed);
  w.u8(b.kind);
  w.u8(b.roof);
  w.u8(b.heightSource);
  w.u16(Math.round(b.height * 10));
  w.u16(Math.round(b.minHeight * 10));
  w.u16(strings.index(b.name));
  writeRings(w, b.rings);
}

function readBuilding(r: Reader, nameAt: NameAt): Building {
  return {
    seed: r.u32(),
    kind: r.u8() as Building['kind'],
    roof: r.u8() as Building['roof'],
    heightSource: r.u8() as Building['heightSource'],
    height: r.u16() / 10,
    minHeight: r.u16() / 10,
    name: nameAt(r.u16()),
    rings: readRings(r),
  };
}

function writeRoad(w: Writer, strings: StringTable, road: Road): void {
  if (road.points.length < 4) throw new BlockFormatError('Road needs at least two points');
  for (const v of road.points) {
    if (v < 0 || v > BLOCK_SIZE) throw new BlockFormatError('Road leaves its block, cut it at the border');
  }
  w.u8(road.class);
  w.u8(
    (road.oneway ? ROAD_FLAGS.oneway : 0) |
      (road.bridge ? ROAD_FLAGS.bridge : 0) |
      (road.tunnel ? ROAD_FLAGS.tunnel : 0) |
      (road.roundabout ? ROAD_FLAGS.roundabout : 0) |
      (road.unpaved ? ROAD_FLAGS.unpaved : 0),
  );
  w.u8(road.lanes);
  w.i8(road.layer);
  w.u16(Math.round(road.width * 100));
  w.u8(road.speedLimit);
  w.u16(strings.index(road.name));
  w.u32(road.startNode);
  w.u32(road.endNode);
  w.points(road.points);
}

function readRoad(r: Reader, nameAt: NameAt): Road {
  const roadClass = r.u8() as Road['class'];
  const flags = r.u8();
  return {
    class: roadClass,
    oneway: (flags & ROAD_FLAGS.oneway) !== 0,
    bridge: (flags & ROAD_FLAGS.bridge) !== 0,
    tunnel: (flags & ROAD_FLAGS.tunnel) !== 0,
    roundabout: (flags & ROAD_FLAGS.roundabout) !== 0,
    unpaved: (flags & ROAD_FLAGS.unpaved) !== 0,
    lanes: r.u8(),
    layer: r.i8(),
    width: r.u16() / 100,
    speedLimit: r.u8(),
    name: nameAt(r.u16()),
    startNode: r.u32(),
    endNode: r.u32(),
    points: r.points(),
  };
}

function writeArea(w: Writer, strings: StringTable, area: Area): void {
  w.u8(area.kind);
  w.u16(strings.index(area.name));
  writeRings(w, area.rings);
}

function readArea(r: Reader, nameAt: NameAt): Area {
  return { kind: r.u8() as Area['kind'], name: nameAt(r.u16()), rings: readRings(r) };
}

function writePoint(w: Writer, p: MapPoint): void {
  w.u8(p.kind);
  w.u8(Math.round((p.heading / (Math.PI * 2)) * 256) & 0xff);
  w.u32(p.node);
  w.coord(p.x);
  w.coord(p.z);
}

function readPoint(r: Reader): MapPoint {
  return {
    kind: r.u8() as MapPoint['kind'],
    heading: (r.u8() / 256) * Math.PI * 2,
    node: r.u32(),
    x: r.coord(),
    z: r.coord(),
  };
}

function writeRings(w: Writer, rings: readonly FlatPoints[]): void {
  if (rings.length === 0) throw new BlockFormatError('Polygon has no outer ring');
  w.u8(rings.length);
  rings.forEach((ring, i) => {
    if (ring.length < 6) throw new BlockFormatError('Ring needs at least three points');
    const isCcw = signedArea(ring) < 0;
    if (isCcw !== (i === 0)) throw new BlockFormatError('Ring has the wrong orientation, use orientRing()');
    w.points(ring);
  });
}

function readRings(r: Reader): FlatPoints[] {
  const count = r.u8();
  const rings: FlatPoints[] = [];
  for (let i = 0; i < count; i++) rings.push(r.points());
  return rings;
}

class StringTable {
  readonly values: string[] = [];
  readonly #indices = new Map<string, number>();

  index(value: string): number {
    if (value === '') return NO_STRING;
    let i = this.#indices.get(value);
    if (i === undefined) {
      i = this.values.length;
      if (i >= NO_STRING) throw new BlockFormatError('Too many names in one block');
      this.values.push(value);
      this.#indices.set(value, i);
    }
    return i;
  }
}

/** Growing little-endian buffer. Integers that do not fit are an error, never silently wrapped. */
class Writer {
  #buffer = new ArrayBuffer(1024);
  #view = new DataView(this.#buffer);
  length = 0;

  u8(v: number): void {
    const at = this.#reserve(1);
    this.#view.setUint8(at, int(v, 0, 0xff));
  }
  i8(v: number): void {
    const at = this.#reserve(1);
    this.#view.setInt8(at, int(v, -0x80, 0x7f));
  }
  u16(v: number): void {
    const at = this.#reserve(2);
    this.#view.setUint16(at, int(v, 0, 0xffff), true);
  }
  i16(v: number): void {
    const at = this.#reserve(2);
    this.#view.setInt16(at, int(v, -0x8000, 0x7fff), true);
  }
  u32(v: number): void {
    const at = this.#reserve(4);
    this.#view.setUint32(at, int(v, 0, 0xffffffff), true);
  }
  i32(v: number): void {
    const at = this.#reserve(4);
    this.#view.setInt32(at, int(v, -0x80000000, 0x7fffffff), true);
  }
  coord(meters: number): void {
    this.i16(Math.round(meters * COORD_SCALE));
  }
  points(points: FlatPoints): void {
    if (points.length % 2 !== 0) throw new BlockFormatError('Points must come in x, z pairs');
    this.u16(points.length / 2);
    for (const v of points) this.coord(v);
  }
  text(value: string): void {
    const encoded = new TextEncoder().encode(value);
    this.u16(encoded.length);
    this.bytes(encoded);
  }
  bytes(value: Uint8Array): void {
    const at = this.#reserve(value.length);
    new Uint8Array(this.#buffer).set(value, at);
  }
  finish(): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.#buffer.slice(0, this.length));
  }

  /** Returns the offset of `size` new bytes. May replace #view, so call it before reading #view. */
  #reserve(size: number): number {
    const at = this.length;
    this.length += size;
    if (this.length > this.#buffer.byteLength) {
      const grown = new ArrayBuffer(Math.max(this.length, this.#buffer.byteLength * 2));
      new Uint8Array(grown).set(new Uint8Array(this.#buffer));
      this.#buffer = grown;
      this.#view = new DataView(grown);
    }
    return at;
  }
}

function int(v: number, min: number, max: number): number {
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new BlockFormatError(`Value ${v} does not fit in ${min}..${max}`);
  }
  return v;
}

class Reader {
  readonly #bytes: Uint8Array<ArrayBuffer>;
  readonly #view: DataView;
  #at = 0;

  constructor(bytes: Uint8Array<ArrayBuffer>) {
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  u8(): number {
    return this.#view.getUint8(this.#skip(1));
  }
  i8(): number {
    return this.#view.getInt8(this.#skip(1));
  }
  u16(): number {
    return this.#view.getUint16(this.#skip(2), true);
  }
  u32(): number {
    return this.#view.getUint32(this.#skip(4), true);
  }
  i32(): number {
    return this.#view.getInt32(this.#skip(4), true);
  }
  coord(): number {
    return this.#view.getInt16(this.#skip(2), true) / COORD_SCALE;
  }
  points(): number[] {
    const values = this.u16() * 2;
    const out: number[] = [];
    for (let i = 0; i < values; i++) out.push(this.coord());
    return out;
  }
  text(): string {
    const length = this.u16();
    const at = this.#skip(length);
    if (at + length > this.#bytes.length) throw new BlockFormatError('Block file is truncated');
    return new TextDecoder().decode(this.#bytes.subarray(at, at + length));
  }

  #skip(size: number): number {
    const at = this.#at;
    this.#at += size;
    return at;
  }
}
