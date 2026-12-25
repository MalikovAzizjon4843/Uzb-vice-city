/** Minimal protobuf reader: only what the OSM PBF format needs. */
export class Pbf {
  #at: number;
  readonly #end: number;
  readonly #bytes: Uint8Array;

  constructor(bytes: Uint8Array, start = 0, end = bytes.length) {
    this.#bytes = bytes;
    this.#at = start;
    this.#end = end;
  }

  /** Reads the next key. Returns the field number, or 0 at the end. `wire` is set as a side effect. */
  next(): number {
    if (this.#at >= this.#end) return 0;
    const key = this.varint();
    this.wire = key & 7;
    return Math.floor(key / 8);
  }
  wire = 0;

  /** Unsigned varint. Exact up to 2^53, far above any OSM id. */
  varint(): number {
    const bytes = this.#bytes;
    let byte = bytes[this.#at++]!;
    if (byte < 0x80) return byte;
    let value = byte & 0x7f;
    let scale = 0x80;
    do {
      if (this.#at >= this.#end) throw new Error('Protobuf message is truncated');
      byte = bytes[this.#at++]!;
      value += (byte & 0x7f) * scale;
      scale *= 0x80;
    } while (byte >= 0x80);
    return value;
  }

  /** Zigzag-coded signed varint. */
  svarint(): number {
    const v = this.varint();
    return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
  }

  /** A length-delimited field as a nested reader. */
  message(): Pbf {
    const [start, end] = this.#range();
    return new Pbf(this.#bytes, start, end);
  }

  bytes(): Uint8Array {
    const [start, end] = this.#range();
    return this.#bytes.subarray(start, end);
  }

  get done(): boolean {
    return this.#at >= this.#end;
  }

  packed(signed: boolean): number[] {
    const r = this.message();
    const out: number[] = [];
    while (!r.done) out.push(signed ? r.svarint() : r.varint());
    return out;
  }

  /** Packed signed varints that store differences. */
  packedDelta(): number[] {
    const out = this.packed(true);
    for (let i = 1; i < out.length; i++) out[i]! += out[i - 1]!;
    return out;
  }

  skip(): void {
    if (this.wire === 0) this.varint();
    else if (this.wire === 1) this.#at += 8;
    else if (this.wire === 2) this.#range();
    else if (this.wire === 5) this.#at += 4;
    else throw new Error(`Unknown protobuf wire type ${this.wire}`);
  }

  #range(): [number, number] {
    const length = this.varint();
    const start = this.#at;
    this.#at += length;
    if (this.#at > this.#end) throw new Error('Protobuf message is truncated');
    return [start, this.#at];
  }
}
