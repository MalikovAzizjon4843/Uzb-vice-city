import type { BlockIndex } from '../contracts/geo';
import { blockIndexAt } from '../contracts/geo';
import { BLOCK_SIZE } from '../contracts/units';
import { blockKey } from '../contracts/world';

/** Blocks closer than this are loaded. Fog hides everything beyond it. */
export const LOAD_DISTANCE = 900;
/** Blocks farther than this are freed. The gap keeps a border from loading and freeing in turns. */
export const UNLOAD_DISTANCE = 1100;

const MAX_IN_FLIGHT = 4;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 1000;
/** After loadAround the place stays loaded this long, for the player to be moved there. */
const ANCHOR_MS = 5000;

export interface StreamerOptions<B extends BlockIndex, P, V> {
  readonly blocks: readonly B[];
  load(block: B): Promise<P>;
  /** Puts a block into the scene in small steps, so that it can be spread over several frames. */
  install(payload: P): Generator<void, V>;
  /** Also gets the view of a block that was abandoned half way, through the generator's `finally`. */
  remove(view: V): void;
  changed(): void;
  failed(block: B, error: unknown): void;
}

type Entry<V> =
  | { state: 'loading' }
  | { state: 'waiting'; until: number }
  | { state: 'installing'; steps: Generator<void, V> }
  | { state: 'ready'; view: V }
  | { state: 'failed'; error: unknown };

interface Anchor {
  readonly x: number;
  readonly z: number;
  until: number;
}

interface Pending {
  readonly keys: readonly string[];
  resolve(): void;
  reject(error: unknown): void;
}

/** Distance from a point to the square of a block, 0 inside it. */
export function blockDistance({ bx, bz }: BlockIndex, x: number, z: number): number {
  const dx = Math.max(bx * BLOCK_SIZE - x, 0, x - (bx + 1) * BLOCK_SIZE);
  const dz = Math.max(bz * BLOCK_SIZE - z, 0, z - (bz + 1) * BLOCK_SIZE);
  return Math.hypot(dx, dz);
}

/** Decides which blocks exist. Knows nothing about three.js, Rapier or workers. */
export class BlockStreamer<B extends BlockIndex, P, V> {
  readonly #options: StreamerOptions<B, P, V>;
  readonly #blocks = new Map<string, B>();
  readonly #entries = new Map<string, Entry<V>>();
  readonly #attempts = new Map<string, number>();
  readonly #views = new Map<string, V>();
  #focus: { x: number; z: number } | null = null;
  #anchors: Anchor[] = [];
  #pending: Pending[] = [];
  #inFlight = 0;
  #disposed = false;

  constructor(options: StreamerOptions<B, P, V>) {
    this.#options = options;
    for (const b of options.blocks) this.#blocks.set(blockKey(b), b);
  }

  /** Blocks that are completely in the scene. */
  get views(): ReadonlyMap<string, V> {
    return this.#views;
  }

  setFocus(x: number, z: number): void {
    this.#focus = { x, z };
  }

  /** Resolves when the block under the point and its eight neighbours are in the scene. */
  loadAround(x: number, z: number): Promise<void> {
    const { bx, bz } = blockIndexAt(x, z);
    const keys: string[] = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const key = blockKey({ bx: bx + dx, bz: bz + dz });
        if (!this.#blocks.has(key)) continue;
        keys.push(key);
        // Asking again is a reason to try a broken block again.
        if (this.#entries.get(key)?.state === 'failed') this.#forget(key);
      }
    }
    const anchor: Anchor = { x, z, until: Infinity };
    this.#anchors.push(anchor);
    const release = (): void => {
      anchor.until = performance.now() + ANCHOR_MS;
    };
    return new Promise<void>((resolve, reject) => {
      this.#pending.push({ keys, resolve, reject });
      this.pump(0);
    }).finally(release);
  }

  /** Call once per frame. Spends about `budgetMs` on putting loaded blocks into the scene. */
  pump(budgetMs: number): void {
    if (this.#disposed) return;
    const now = performance.now();
    this.#anchors = this.#anchors.filter((a) => a.until > now);
    this.#unload();
    this.#request(now);
    this.#install(now + budgetMs);
    this.#settle();
  }

  dispose(): void {
    this.#disposed = true;
    for (const key of [...this.#entries.keys()]) this.#free(key);
    this.#entries.clear();
    for (const p of this.#pending.splice(0)) p.reject(new Error('The world was disposed'));
  }

  #distance(block: B): number {
    let d = this.#focus ? blockDistance(block, this.#focus.x, this.#focus.z) : Infinity;
    for (const a of this.#anchors) d = Math.min(d, blockDistance(block, a.x, a.z));
    return d;
  }

  #unload(): void {
    let changed = false;
    for (const key of [...this.#entries.keys()]) {
      if (this.#distance(this.#blocks.get(key)!) <= UNLOAD_DISTANCE) continue;
      changed = this.#free(key) || changed;
      this.#forget(key);
    }
    if (changed) this.#options.changed();
  }

  #forget(key: string): void {
    this.#entries.delete(key);
    this.#attempts.delete(key);
  }

  /** True when a complete block left the scene. */
  #free(key: string): boolean {
    const entry = this.#entries.get(key);
    if (entry?.state === 'installing') entry.steps.return(undefined as never);
    if (entry?.state !== 'ready') return false;
    this.#views.delete(key);
    this.#options.remove(entry.view);
    return true;
  }

  #request(now: number): void {
    if (this.#inFlight >= MAX_IN_FLIGHT) return;
    const wanted: { key: string; block: B; distance: number }[] = [];
    for (const [key, block] of this.#blocks) {
      const entry = this.#entries.get(key);
      if (entry && !(entry.state === 'waiting' && entry.until <= now)) continue;
      const distance = this.#distance(block);
      if (distance <= LOAD_DISTANCE) wanted.push({ key, block, distance });
    }
    wanted.sort((a, b) => a.distance - b.distance);
    for (const { key, block } of wanted.slice(0, MAX_IN_FLIGHT - this.#inFlight)) void this.#load(key, block);
  }

  async #load(key: string, block: B): Promise<void> {
    const entry: Entry<V> = { state: 'loading' };
    this.#entries.set(key, entry);
    this.#inFlight++;
    let next: Entry<V>;
    try {
      next = { state: 'installing', steps: this.#options.install(await this.#options.load(block)) };
    } catch (error) {
      const attempts = (this.#attempts.get(key) ?? 0) + 1;
      this.#attempts.set(key, attempts);
      next =
        attempts < MAX_ATTEMPTS
          ? { state: 'waiting', until: performance.now() + RETRY_MS * attempts }
          : { state: 'failed', error };
      if (next.state === 'failed' && !this.#disposed) this.#options.failed(block, error);
    }
    this.#inFlight--;
    // Freed while loading: the result belongs to nobody.
    if (this.#disposed || this.#entries.get(key) !== entry) return;
    this.#entries.set(key, next);
    // Before the first frame nobody else calls pump.
    if (this.#pending.length > 0) {
      if (next.state === 'waiting') setTimeout(() => this.pump(0), next.until - performance.now() + 1);
      this.pump(0);
    }
  }

  #install(deadline: number): void {
    const urgent = new Set(this.#pending.flatMap((p) => p.keys));
    let changed = false;
    for (const [key, entry] of [...this.#entries]) {
      if (entry.state !== 'installing') continue;
      while (urgent.has(key) || performance.now() < deadline) {
        const step = entry.steps.next();
        if (!step.done) continue;
        this.#entries.set(key, { state: 'ready', view: step.value });
        this.#views.set(key, step.value);
        changed = true;
        break;
      }
    }
    if (changed) this.#options.changed();
  }

  #settle(): void {
    this.#pending = this.#pending.filter((p) => {
      const entries = p.keys.map((k) => this.#entries.get(k));
      const failed = entries.find((e) => e?.state === 'failed');
      if (failed?.state === 'failed') p.reject(failed.error);
      else if (entries.every((e) => e?.state === 'ready')) p.resolve();
      else return true;
      return false;
    });
  }
}
