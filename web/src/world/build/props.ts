import type { BlockData, Road } from '../../contracts/block';
import { AreaKind, PointKind, RoadClass, isDrivable } from '../../contracts/block';
import { headingOf, headingToYaw } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import { Surface } from '../../contracts/world';
import type { PropBatch } from './payload';
import { CELLS, PropKind, SURFACE_SIZE } from './payload';
import { distanceToSegment, hash01, rasterize } from './polygon';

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

type Placed = [x: number, z: number, yaw: number, scale: number];

export function buildProps(
  block: BlockData, surface: Uint8Array, footprints: Uint8Array,
): { trees: (PropBatch | null)[]; props: PropBatch[] } {
  const byKind = new Map<PropKind, Placed[]>();
  const trees: Placed[][] = Array.from({ length: CELLS * CELLS }, () => []);
  const isBuilt = (x: number, z: number): boolean => footprints[sampleAt(x, z)] === 1;
  const drivable = block.roads.filter((r) => isDrivable(r.class));

  block.points.forEach((p, i) => {
    const kind = KINDS[p.kind];
    if (kind === undefined) return;
    // Some objects are mapped on the road itself, and nothing solid may stand on a carriageway.
    const at =
      kind === PropKind.BusStop
        ? placeShelter(drivable, p.x, p.z, p.heading)
        : withHeading(moveOffRoads(drivable, p.x, p.z, WIDE_MARGIN[kind]), p.heading);
    if (!at || isBuilt(at.x, at.z)) return;
    if (kind === PropKind.Tree) {
      trees[treeCell(at.x, at.z)]!.push([at.x, at.z, hash01(i, 1) * 6.28, 0.8 + hash01(i, 2) * 0.5]);
    } else {
      const list = byKind.get(kind) ?? [];
      list.push([at.x, at.z, headingToYaw(at.heading), 1]);
      byKind.set(kind, list);
    }
  });

  for (const [x, z, yaw, scale] of plant(block, surface, footprints)) trees[treeCell(x, z)]!.push([x, z, yaw, scale]);
  return {
    trees: trees.map((list) => (list.length > 0 ? batch(PropKind.Tree, list) : null)),
    props: [...byKind].map(([kind, list]) => batch(kind, list)),
  };
}

function batch(kind: PropKind, list: readonly Placed[]): PropBatch {
  return { kind, items: new Float32Array(list.flat()) };
}

function sampleAt(x: number, z: number): number {
  const clamp = (v: number): number => Math.min(SURFACE_SIZE - 1, Math.max(0, Math.floor(v)));
  return clamp(z) * SURFACE_SIZE + clamp(x);
}

function treeCell(x: number, z: number): number {
  const clamp = (v: number): number => Math.min(CELLS - 1, Math.max(0, Math.floor((v / BLOCK_SIZE) * CELLS)));
  return clamp(z) * CELLS + clamp(x);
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
function plant(block: BlockData, surface: Uint8Array, footprints: Uint8Array): Placed[] {
  const out: Placed[] = [];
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
        out.push([x, z, hash01(i, j, 3) * 6.28, 0.75 + hash01(i, j, 4) * 0.6]);
      }
    }
  }
  if (out.length <= MAX_PLANTED) return out;
  const keep = MAX_PLANTED / out.length;
  return out.filter((_, i) => hash01(i, block.bx, block.bz) < keep);
}
