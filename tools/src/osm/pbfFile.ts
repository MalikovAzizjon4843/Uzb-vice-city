import type { FileHandle } from 'node:fs/promises';
import { open } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { Pbf } from './protobuf';
import type { OsmMember, Tags } from './types';

const SUPPORTED = new Set(['OsmSchema-V0.6', 'DenseNodes']);
const MEMBER_TYPES = ['node', 'way', 'relation'] as const;

interface Blob {
  readonly offset: number;
  readonly size: number;
}

/** Callbacks get the bare position or references first, so tags are built only for what is kept. */
export interface PbfVisitor {
  node?(id: number, lat: number, lon: number, tags: () => Tags): void;
  way?(id: number, refs: () => number[], tags: () => Tags): void;
  relation?(id: number, members: () => OsmMember[], tags: () => Tags): void;
}

/** Reads an .osm.pbf file (https://wiki.openstreetmap.org/wiki/PBF_Format), as often as needed. */
export class PbfFile {
  readonly timestamp: string;
  readonly #file: FileHandle;
  readonly #blobs: readonly Blob[];
  /** What each blob holds, learned on the first read, so later passes skip the rest. */
  readonly #kinds = new Map<Blob, Set<keyof PbfVisitor>>();

  private constructor(file: FileHandle, blobs: readonly Blob[], timestamp: string) {
    this.#file = file;
    this.#blobs = blobs;
    this.timestamp = timestamp;
  }

  static async open(path: string): Promise<PbfFile> {
    const file = await open(path);
    try {
      const { size } = await file.stat();
      const blobs: Blob[] = [];
      let timestamp: string | undefined;
      for (let at = 0; at < size;) {
        const headerSize = (await readAt(file, at, 4)).readUInt32BE(0);
        if (headerSize > 64 * 1024) throw new Error(`${path} is not an .osm.pbf file`);
        const header = readBlobHeader(await readAt(file, at + 4, headerSize));
        const blob = { offset: at + 4 + headerSize, size: header.size };
        if (blob.offset + blob.size > size) throw new Error(`${path} is truncated, download it again`);
        if (header.type === 'OSMHeader') timestamp = readHeader(await inflate(file, blob));
        else if (header.type === 'OSMData') blobs.push(blob);
        at = blob.offset + blob.size;
      }
      if (timestamp === undefined) throw new Error(`${path} has no OSM header`);
      return new PbfFile(file, blobs, timestamp);
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  close(): Promise<void> {
    return this.#file.close();
  }

  async read(visitor: PbfVisitor): Promise<void> {
    for (const blob of this.#blobs) {
      const known = this.#kinds.get(blob);
      if (known && ![...known].some((kind) => visitor[kind])) continue;
      this.#kinds.set(blob, readBlock(await inflate(this.#file, blob), visitor));
    }
  }
}

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error('OSM file is truncated, download it again');
  return buffer;
}

function readBlobHeader(bytes: Uint8Array): { type: string; size: number } {
  const r = new Pbf(bytes);
  let type = '';
  let size = 0;
  for (let f = r.next(); f; f = r.next()) {
    if (f === 1) type = text(r.bytes());
    else if (f === 3) size = r.varint();
    else r.skip();
  }
  return { type, size };
}

async function inflate(file: FileHandle, blob: Blob): Promise<Uint8Array> {
  const r = new Pbf(await readAt(file, blob.offset, blob.size));
  for (let f = r.next(); f; f = r.next()) {
    if (f === 1) return r.bytes();
    if (f === 3) return inflateSync(r.bytes());
    if (f === 2) r.skip();
    else throw new Error('OSM file uses a compression other than zlib');
  }
  throw new Error('OSM file has an empty blob');
}

function readHeader(bytes: Uint8Array): string {
  const r = new Pbf(bytes);
  let seconds = 0;
  for (let f = r.next(); f; f = r.next()) {
    if (f === 4) {
      const feature = text(r.bytes());
      if (!SUPPORTED.has(feature)) throw new Error(`OSM file needs the unsupported feature ${feature}`);
    } else if (f === 32) seconds = r.varint();
    else r.skip();
  }
  if (seconds === 0) throw new Error('OSM file does not say how old its data is');
  return new Date(seconds * 1000).toISOString();
}

function readBlock(bytes: Uint8Array, visitor: PbfVisitor): Set<keyof PbfVisitor> {
  const strings: string[] = [];
  const groups: Pbf[] = [];
  let granularity = 100;
  const r = new Pbf(bytes);
  for (let f = r.next(); f; f = r.next()) {
    if (f === 1) {
      const table = r.message();
      while (table.next()) strings.push(text(table.bytes()));
    } else if (f === 2) groups.push(r.message());
    else if (f === 17) granularity = r.varint();
    else if ((f === 19 || f === 20) && r.varint() !== 0) throw new Error('OSM file uses coordinate offsets');
    else if (f === 18) r.skip();
  }

  const scale = granularity * 1e-9;
  const kinds = new Set<keyof PbfVisitor>();
  for (const group of groups) {
    for (let f = group.next(); f; f = group.next()) {
      const kind = f === 1 || f === 2 ? 'node' : f === 3 ? 'way' : f === 4 ? 'relation' : undefined;
      if (kind) kinds.add(kind);
      if (!kind || !visitor[kind]) group.skip();
      else if (f === 1) readNode(group.message(), strings, scale, visitor);
      else if (f === 2) readDense(group.message(), strings, scale, visitor);
      else if (f === 3) readWay(group.message(), strings, visitor);
      else readRelation(group.message(), strings, visitor);
    }
  }
  return kinds;
}

function readNode(r: Pbf, strings: string[], scale: number, visitor: PbfVisitor): void {
  let id = 0;
  let lat = 0;
  let lon = 0;
  let keys: number[] = [];
  let vals: number[] = [];
  for (let f = r.next(); f; f = r.next()) {
    if (f === 1) id = r.svarint();
    else if (f === 2) keys = r.packed(false);
    else if (f === 3) vals = r.packed(false);
    else if (f === 8) lat = r.svarint();
    else if (f === 9) lon = r.svarint();
    else r.skip();
  }
  visitor.node?.(id, lat * scale, lon * scale, () => makeTags(strings, keys, vals));
}

function readDense(r: Pbf, strings: string[], scale: number, visitor: PbfVisitor): void {
  let ids: number[] = [];
  let lats: number[] = [];
  let lons: number[] = [];
  let keysVals: number[] = [];
  for (let f = r.next(); f; f = r.next()) {
    if (f === 1) ids = r.packedDelta();
    else if (f === 8) lats = r.packedDelta();
    else if (f === 9) lons = r.packedDelta();
    else if (f === 10) keysVals = r.packed(false);
    else r.skip();
  }
  // keysVals holds key, value, key, value, 0 for each node, or nothing when no node has tags.
  let at = 0;
  for (let i = 0; i < ids.length; i++) {
    const start = at;
    while (at < keysVals.length && keysVals[at] !== 0) at += 2;
    const end = at++;
    visitor.node?.(ids[i]!, lats[i]! * scale, lons[i]! * scale, () => {
      const tags: Record<string, string> = {};
      for (let k = start; k < end; k += 2) tags[strings[keysVals[k]!]!] = strings[keysVals[k + 1]!]!;
      return tags;
    });
  }
}

function readWay(r: Pbf, strings: string[], visitor: PbfVisitor): void {
  let id = 0;
  let keys: number[] = [];
  let vals: number[] = [];
  let refs: number[] = [];
  for (let f = r.next(); f; f = r.next()) {
    if (f === 1) id = r.varint();
    else if (f === 2) keys = r.packed(false);
    else if (f === 3) vals = r.packed(false);
    else if (f === 8) refs = r.packedDelta();
    else r.skip();
  }
  visitor.way?.(
    id,
    () => refs,
    () => makeTags(strings, keys, vals),
  );
}

function readRelation(r: Pbf, strings: string[], visitor: PbfVisitor): void {
  let id = 0;
  let keys: number[] = [];
  let vals: number[] = [];
  let roles: number[] = [];
  let refs: number[] = [];
  let types: number[] = [];
  for (let f = r.next(); f; f = r.next()) {
    if (f === 1) id = r.varint();
    else if (f === 2) keys = r.packed(false);
    else if (f === 3) vals = r.packed(false);
    else if (f === 8) roles = r.packed(false);
    else if (f === 9) refs = r.packedDelta();
    else if (f === 10) types = r.packed(false);
    else r.skip();
  }
  const members = (): OsmMember[] =>
    refs.map((ref, i) => ({ type: MEMBER_TYPES[types[i]!]!, ref, role: strings[roles[i]!]! }));
  visitor.relation?.(id, members, () => makeTags(strings, keys, vals));
}

function makeTags(strings: string[], keys: number[], vals: number[]): Tags {
  const tags: Record<string, string> = {};
  keys.forEach((k, i) => (tags[strings[k]!] = strings[vals[i]!]!));
  return tags;
}

const decoder = new TextDecoder();
function text(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}
