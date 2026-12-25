import type { BlockIndex } from './geo';
import { BLOCK_FORMAT_VERSION } from './block';

/** Written by the converter to web/public/cities/{cityId}/manifest.json. The game loads it first. */
export interface CityManifest {
  readonly cityId: string;
  /** Must equal BLOCK_FORMAT_VERSION, otherwise the blocks have to be generated again. */
  readonly formatVersion: number;
  /** Date of the source data, ISO 8601. */
  readonly sourceDate: string;
  /** Credit lines that the game shows on screen. */
  readonly attribution: readonly string[];
  /** Only blocks that exist as files. */
  readonly blocks: readonly ManifestBlock[];
  /** City spawns moved onto real roads. The first one is the default. */
  readonly spawns: readonly SpawnPoint[];
}

export interface ManifestBlock extends BlockIndex {
  /** File size in bytes. */
  readonly bytes: number;
  /** Short content hash, used to bust the HTTP cache. */
  readonly hash: string;
}

/** World metres and compass heading in radians, see geo.ts. */
export interface SpawnPoint {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export function blockFileName({ bx, bz }: BlockIndex): string {
  return `${bx}_${bz}.bin`;
}

/** `base` is Vite's BASE_URL and ends with a slash. */
export function manifestUrl(base: string, cityId: string): string {
  return `${base}cities/${cityId}/manifest.json`;
}

export function blockUrl(base: string, cityId: string, block: ManifestBlock): string {
  return `${base}cities/${cityId}/blocks/${blockFileName(block)}?v=${block.hash}`;
}

/** Rejects a manifest that belongs to another city or was made for another block format. */
export function assertManifest(json: unknown, cityId: string): CityManifest {
  const m = json as Partial<CityManifest> | null;
  if (typeof m !== 'object' || m === null || !Array.isArray(m.blocks) || !Array.isArray(m.spawns)) {
    throw new Error(`Manifest of ${cityId} is malformed`);
  }
  if (m.cityId !== cityId) throw new Error(`Manifest belongs to ${String(m.cityId)}, not ${cityId}`);
  if (m.formatVersion !== BLOCK_FORMAT_VERSION) {
    throw new Error(
      `Blocks of ${cityId} have format ${String(m.formatVersion)}, the game needs ${BLOCK_FORMAT_VERSION}. Run the converter again.`,
    );
  }
  return m as CityManifest;
}
