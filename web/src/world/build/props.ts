import type { BlockData, Road } from '../../contracts/block';
import { AreaKind, PointKind, RoadClass, isDrivable } from '../../contracts/block';
import { headingOf, headingToYaw } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import { Surface } from '../../contracts/world';
import type { PropBatch } from './payload';
import type { MedianStrip } from './medians';
import { PROP_CELLS, PropKind, SURFACE_SIZE } from './payload';
import { distanceToSegment, hash01, rasterize } from './polygon';
import type { Placed } from './streetside';
import { furnish } from './streetside';

const KINDS: Partial<Record<PointKind, PropKind>> = {
  [PointKind.Tree]: PropKind.Tree,
  [PointKind.StreetLamp]: PropKind.StreetLamp,
  [PointKind.BusStop]: PropKind.BusStop,
  [PointKind.Fountain]: PropKind.Fountain,
  [PointKind.Fuel]: PropKind.Fuel,
};

/** From the middle of an object to the edge of a carriageway. Enough for its colliders at any angle. */
const ROAD_MARGIN = 1;
const WIDE_MARGIN: Partial<Record<PropKind, number>> = {
  [PropKind.BusStop]: 2.4,
  [PropKind.Fountain]: 3.4,
  [PropKind.Fuel]: 4.8,
};
/** A shelter that stands along a straight road can be closer. Half sizes as in blockColliders.ts. */
const SHELTER = { halfLength: 2, halfDepth: 0.85, margin: 1.35 } as const;
/** A bus stop farther than this from any street keeps the direction from the map. */
const STOP_REACH = 20;
/** Trees that the map does not have, only to fill parks and woods. */
const PARK_SPACING = 13;
const FOREST_SPACING = 9;
const MAX_PLANTED = 500;

export function buildProps(
  block: BlockData, surface: Uint8Array, footprints: Uint8Array, medians: readonly MedianStrip[] = [],
): PropBatch[] {
  const byKind = new Map<PropKind, Placed[]>();
  const put = (kind: PropKind, at: Placed): void => {
    const list = byKind.get(kind);
    if (list) list.push(at);
    else byKind.set(kind, [at]);
  };
  const isBuilt = (x: number, z: number): boolean => footprints[sampleAt(x, z)] === 1;
  const drivable = block.roads.filter((r) => isDrivable(r.class));
  const taken = new Crowd();

  block.points.forEach((p, i) => {
    const kind = KINDS[p.kind];
    if (kind === undefined) return;
    // Some objects are mapped on the road itself, and nothing solid may stand on a carriageway.
    const at =
      kind === PropKind.BusStop
        ? placeShelter(drivable, p.x, p.z, p.heading)
        : withHeading(moveOffRoads(drivable, p.x, p.z, WIDE_MARGIN[kind]), p.heading);
    if (!at || isBuilt(at.x, at.z)) return;
    taken.add(at.x, at.z, WIDE_MARGIN[kind] ?? 0.5);
    if (kind === PropKind.Tree) put(parkTree(hash01(i, 5)), [at.x, at.z, hash01(i, 1) * 6.28, 0.8 + hash01(i, 2) * 0.4]);
    else put(kind, [at.x, at.z, headingToYaw(at.heading), 1]);
  });

  furnish(block, medians, {
    isOpen: (x, z) => !isBuilt(x, z) && surface[sampleAt(x, z)] !== Surface.Water,
    claim(x, z, radius) {
      if (!taken.isFree(x, z, radius)) return false;
      taken.add(x, z, 0.3);
      return true;
    },
    put,
  });
  for (const [kind, at] of plant(block, surface, footprints)) if (taken.isFree(at[0], at[1], 2)) put(kind, at);
  return [...byKind].map(([kind, list]) => batch(kind, list));
}

/** What already stands somewhere, in a grid. */
class Crowd {
  readonly #cells = new Map<number, number[]>();

  add(x: number, z: number, radius: number): void {
    const key = Math.floor(x / 16) * 1000 + Math.floor(z / 16);
    const cell = this.#cells.get(key);
    if (cell) cell.push(x, z, radius);
    else this.#cells.set(key, [x, z, radius]);
  }

  /** Nothing within `radius`, which is at most 12. */
  isFree(x: number, z: number, radius: number): boolean {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cell = this.#cells.get((cx + dx) * 1000 + cz + dz);
        for (let i = 0; cell && i < cell.length; i += 3) {
          if (Math.hypot(cell[i]! - x, cell[i + 1]! - z) < radius + cell[i + 2]!) return false;
        }
      }
    }
    return true;
  }
}

function parkTree(pick: number): PropKind {
  return pick < 0.42 ? PropKind.Tree : pick < 0.68 ? PropKind.Plane : pick < 0.86 ? PropKind.Spruce : PropKind.Poplar;
}

/** Sorted by cell. Inside a cell the order is random, so that leaving out the last ones thins a wood evenly. */
function batch(kind: PropKind, list: readonly Placed[]): PropBatch {
  const cellOf = (p: Placed): number => {
    const clamp = (v: number): number => Math.min(PROP_CELLS - 1, Math.max(0, Math.floor((v / BLOCK_SIZE) * PROP_CELLS)));
    return clamp(p[1]) * PROP_CELLS + clamp(p[0]);
  };
  const sorted = list
    .map((p) => ({ p, cell: cellOf(p), order: hash01(Math.round(p[0] * 32), Math.round(p[1] * 32), 77) }))
    .sort((a, b) => a.cell - b.cell || a.order - b.order);
  const starts = new Uint16Array(PROP_CELLS ** 2 + 1);
  for (const { cell } of sorted) starts[cell + 1]!++;
  for (let i = 1; i < starts.length; i++) starts[i]! += starts[i - 1]!;
  return { kind, items: new Float32Array(sorted.flatMap(({ p }) => [...p])), starts };
}

function sampleAt(x: number, z: number): number {
  const clamp = (v: number): number => Math.min(SURFACE_SIZE - 1, Math.max(0, Math.floor(v)));
  return clamp(z) * SURFACE_SIZE + clamp(x);
}

interface Place {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

function withHeading(at: { x: number; z: number } | null, heading: number): Place | null {
  return at && { ...at, heading };
}

/** Along the street with the open side to it, close to the edge if the whole shelter stays off every road. */
function placeShelter(roads: readonly Road[], x: number, z: number, heading: number): Place | null {
  for (const margin of [SHELTER.margin, WIDE_MARGIN[PropKind.BusStop]]) {
    const at = moveOffRoads(roads, x, z, margin);
    if (!at) continue;
    const place = { ...at, heading: headingToStreet(roads, at.x, at.z) ?? heading };
    if (isShelterClear(roads, place)) return place;
  }
  return null;
}

function headingToStreet(roads: readonly Road[], x: number, z: number): number | null {
  let nearest = STOP_REACH;
  let heading: number | null = null;
  for (const road of roads) {
    if (road.class > RoadClass.Residential) continue;
    const p = road.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i]!, az = p[i + 1]!, bx = p[i + 2]!, bz = p[i + 3]!;
      const { distance, t } = distanceToSegment(x, z, ax, az, bx, bz);
      if (distance >= nearest) continue;
      nearest = distance;
      heading = headingOf(ax + (bx - ax) * t - x, az + (bz - az) * t - z);
    }
  }
  return heading;
}

function isShelterClear(roads: readonly Road[], { x, z, heading }: Place): boolean {
  const fx = Math.sin(heading), fz = -Math.cos(heading);
  for (let along = -SHELTER.halfLength; along <= SHELTER.halfLength; along += SHELTER.halfLength / 2) {
    for (const forward of [-SHELTER.halfDepth, SHELTER.halfDepth]) {
      const px = x + fx * forward - fz * along, pz = z + fz * forward + fx * along;
      for (const road of roads) {
        const p = road.points;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const { distance } = distanceToSegment(px, pz, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
          if (distance < road.width / 2 + 0.2) return false;
        }
      }
    }
  }
  return true;
}

/** Null when there is no free place nearby. */
export function moveOffRoads(
  roads: readonly Road[], x: number, z: number, margin = ROAD_MARGIN,
): { x: number; z: number } | null {
  for (let attempt = 0; attempt < 8; attempt++) {
    let push: { x: number; z: number } | null = null;
    let deepest = 1e-3;
    for (const road of roads) {
      const clear = road.width / 2 + margin;
      const p = road.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i]!, az = p[i + 1]!, bx = p[i + 2]!, bz = p[i + 3]!;
        const length = Math.hypot(bx - ax, bz - az);
        const { distance, t } = distanceToSegment(x, z, ax, az, bx, bz);
        if (length < 0.05 || clear - distance <= deepest) continue;
        deepest = clear - distance;
        // Sideways from the road, to the side the point is already on. On the centre line: to the right.
        const nx = -(bz - az) / length, nz = (bx - ax) / length;
        const side = (x - ax) * nx + (z - az) * nz >= -0.01 ? 1 : -1;
        push = { x: ax + (bx - ax) * t + nx * side * (clear + 0.01), z: az + (bz - az) * t + nz * side * (clear + 0.01) };
      }
    }
    if (!push) return { x, z };
    ({ x, z } = push);
  }
  return null;
}

/** Trees on a jittered world grid, so that a park cut by a block border stays even. */
function plant(block: BlockData, surface: Uint8Array, footprints: Uint8Array): [PropKind, Placed][] {
  const out: [PropKind, Placed][] = [];
  const isFree = (x: number, z: number): boolean => {
    for (const [dx, dz] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
      const at = sampleAt(x + dx, z + dz);
      if (surface[at] !== Surface.Grass || footprints[at] === 1) return false;
    }
    return true;
  };
  for (const area of block.areas) {
    if (area.kind !== AreaKind.Park && area.kind !== AreaKind.Forest) continue;
    const spacing = area.kind === AreaKind.Forest ? FOREST_SPACING : PARK_SPACING;
    const inside = new Set<number>();
    rasterize(area.rings, SURFACE_SIZE, (x, z) => void inside.add(z * SURFACE_SIZE + x));
    const first = (blockIndex: number): number => Math.floor((blockIndex * BLOCK_SIZE) / spacing);
    const count = Math.ceil(BLOCK_SIZE / spacing) + 1;
    for (let i = first(block.bx); i <= first(block.bx) + count; i++) {
      for (let j = first(block.bz); j <= first(block.bz) + count; j++) {
        const x = (i + 0.15 + hash01(i, j, 1) * 0.7) * spacing - block.bx * BLOCK_SIZE;
        const z = (j + 0.15 + hash01(i, j, 2) * 0.7) * spacing - block.bz * BLOCK_SIZE;
        if (x < 0 || z < 0 || x >= BLOCK_SIZE || z >= BLOCK_SIZE) continue;
        if (!inside.has(sampleAt(x, z)) || !isFree(x, z)) continue;
        out.push([parkTree(hash01(i, j, 5)), [x, z, hash01(i, j, 3) * 6.28, 0.7 + hash01(i, j, 4) * 0.45]]);
      }
    }
  }
  if (out.length <= MAX_PLANTED) return out;
  const keep = MAX_PLANTED / out.length;
  return out.filter((_, i) => hash01(i, block.bx, block.bz) < keep);
}
