import type { BlockIndex, LatLon } from './geo';
import { arr, bool, fail, idAt, latLon, num, obj, str, unique } from './parse';
import { BLOCK_SIZE } from './units';

export { CityConfigError, isCityId } from './parse';

/** Hand-written description of a city: cities/{cityId}.json. Adding a city must need nothing else. */
export interface CityConfig {
  /** Same as the file name. Lower-case letters, digits and dashes. */
  readonly id: string;
  readonly name: string;
  /** Menu position. The lowest `order` among visible cities is the default city. */
  readonly order: number;
  /** Hidden cities open only with ?city={id}. Used for test maps. */
  readonly hidden: boolean;
  /** World origin. Changing it invalidates every generated block. */
  readonly center: LatLon;
  /** Metres from the centre. Every value is a multiple of 512. */
  readonly bounds: CityBounds;
  readonly spawns: readonly SpawnConfig[];
  readonly races: readonly RaceConfig[];
}

export interface CityBounds {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/** Approximate place. The converter moves it to the nearest drivable road, see CityManifest.spawns. */
export interface SpawnConfig extends LatLon {
  readonly id: string;
  readonly name: string;
}

/**
 * A circuit: from the last checkpoint it goes back to the first one, which is the start and the finish.
 * `npm run routes` finds the streets between them.
 */
export interface RaceConfig {
  readonly id: string;
  readonly name: string;
  readonly laps: number;
  readonly checkpoints: readonly LatLon[];
}

/** Validates parsed JSON. Throws CityConfigError with the path of the wrong field. */
export function parseCityConfig(json: unknown): CityConfig {
  const root = obj(json, 'city');
  const id = idAt(root['id'], 'id');
  const b = obj(root['bounds'], 'bounds');
  const edge = (key: string): number => {
    const v = num(b[key], `bounds.${key}`);
    if (v % BLOCK_SIZE !== 0) fail(`bounds.${key}`, `must be a multiple of ${BLOCK_SIZE}`);
    return v;
  };
  const bounds = { minX: edge('minX'), minZ: edge('minZ'), maxX: edge('maxX'), maxZ: edge('maxZ') };
  if (bounds.minX >= bounds.maxX || bounds.minZ >= bounds.maxZ) fail('bounds', 'is empty');

  const spawns = arr(root['spawns'], 'spawns').map((raw, i): SpawnConfig => {
    const at = `spawns[${i}]`;
    const s = obj(raw, at);
    return { id: idAt(s['id'], `${at}.id`), name: str(s['name'], `${at}.name`), ...latLon(s, at) };
  });
  if (spawns.length === 0) fail('spawns', 'needs at least one spawn');
  unique(spawns, 'spawns');

  const races = arr(root['races'], 'races').map((raw, i): RaceConfig => {
    const at = `races[${i}]`;
    const r = obj(raw, at);
    const laps = num(r['laps'], `${at}.laps`);
    if (!Number.isInteger(laps) || laps < 1) fail(`${at}.laps`, 'must be a positive integer');
    const checkpoints = arr(r['checkpoints'], `${at}.checkpoints`).map((c, j) =>
      latLon(obj(c, `${at}.checkpoints[${j}]`), `${at}.checkpoints[${j}]`),
    );
    if (checkpoints.length < 2) fail(`${at}.checkpoints`, 'needs at least two points');
    return { id: idAt(r['id'], `${at}.id`), name: str(r['name'], `${at}.name`), laps, checkpoints };
  });
  unique(races, 'races');

  return {
    id,
    name: str(root['name'], 'name'),
    order: num(root['order'], 'order'),
    hidden: root['hidden'] === undefined ? false : bool(root['hidden'], 'hidden'),
    center: latLon(obj(root['center'], 'center'), 'center'),
    bounds,
    spawns,
    races,
  };
}

/** Every block inside the city bounds, west to east, then north to south. */
export function listBlocks(bounds: CityBounds): BlockIndex[] {
  const out: BlockIndex[] = [];
  for (let bz = bounds.minZ / BLOCK_SIZE; bz < bounds.maxZ / BLOCK_SIZE; bz++) {
    for (let bx = bounds.minX / BLOCK_SIZE; bx < bounds.maxX / BLOCK_SIZE; bx++) out.push({ bx, bz });
  }
  return out;
}
