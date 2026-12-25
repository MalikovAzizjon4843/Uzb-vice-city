import type { BlockData } from '@game/web/contracts/block';
import { isDrivable, RoadClass } from '@game/web/contracts/block';
import type { CityConfig } from '@game/web/contracts/city';
import { listBlocks } from '@game/web/contracts/city';
import type { BlockIndex, LatLon } from '@game/web/contracts/geo';
import { createProjection, snapToGrid } from '@game/web/contracts/geo';
import type { SpawnPoint } from '@game/web/contracts/manifest';
import type { LatLonBox, OsmData } from '../osm/types';
import type { CityOutput } from '../writeCity';
import { buildAreas } from './areas';
import { addFootprints, buildOsmStructures, clearRoads } from './buildings';
import type { Polygon } from './geometry';
import {
  areaOf,
  blockOf,
  blockSquare,
  boxOf,
  centroid,
  intersect,
  toBlockPoints,
  toBlockRings,
  toMeters,
  toUnits,
} from './geometry';
import { buildPoints } from './points';
import { RoadFinder } from './roadFinder';
import type { RoadPiece } from './roads';
import { buildRoads } from './roads';
import { MapSource } from './source';

/** Building outlines as open or closed rings of positions, outline first. */
export type Footprint = readonly (readonly LatLon[])[];

export interface CityReport {
  readonly buildings: { osm: number; footprints: number; passages: number; trimmed: number; dropped: number };
  readonly roads: number;
  readonly areas: number;
  readonly points: number;
  /** Share of drivable road length that belongs to one connected network, 0..1. */
  readonly connected: number;
}

const OSM_CREDIT = '© OpenStreetMap contributors';
const FOOTPRINT_CREDIT = 'Microsoft Building Footprints';
/** Smaller slivers appear where an area only touches a block border. */
const MIN_AREA = 1;
const MAX_HOLES = 254;
const SPAWN_REACH = 1000;

/** The city and a margin around it, so that whatever crosses the edge is read whole. */
export function cityBox(city: CityConfig, margin = 200): LatLonBox {
  const { toLatLon } = createProjection(city.center);
  const nw = toLatLon({ x: city.bounds.minX - margin, z: city.bounds.minZ - margin });
  const se = toLatLon({ x: city.bounds.maxX + margin, z: city.bounds.maxZ + margin });
  return { north: nw.lat, west: nw.lon, south: se.lat, east: se.lon };
}

export function buildCity(
  city: CityConfig,
  osm: OsmData,
  footprints: readonly Footprint[],
): { output: CityOutput; report: CityReport } {
  const projection = createProjection(city.center);
  const source = new MapSource(osm, projection);
  const blocks = new Map(listBlocks(city.bounds).map((b) => [keyOf(b), emptyBlock(b)]));
  const blockAt = (index: BlockIndex): MutableBlock | undefined => blocks.get(keyOf(index));

  const network = buildRoads(source, (b) => blocks.has(keyOf(b)));
  const finder = new RoadFinder(network.pieces);
  for (const { wayId: _, block, line, passage: __, ...road } of network.pieces) {
    blockAt(block)!.roads.push({ ...road, points: toBlockPoints(line, block) });
  }

  const fromOsm = buildOsmStructures(source);
  const outlines = footprints.map((rings): Polygon =>
    rings.map((ring) =>
      ring.map((p) => {
        const { x, z } = projection.toWorld(p);
        return { x: toUnits(x), y: toUnits(z) };
      }),
    ),
  );
  const added = addFootprints(fromOsm, outlines, source);
  const cleared = clearRoads([...fromOsm, ...added], network.pieces);
  const counts = { osm: 0, footprint: 0 };
  for (const s of cleared.structures) {
    const block = blockAt(blockOf(centroid(s.polygon)));
    if (!block) continue;
    counts[s.source]++;
    const { source: _, polygon, ...building } = s;
    block.buildings.push({ ...building, rings: toBlockRings(limitHoles(polygon), block) });
  }

  for (const area of buildAreas(source)) {
    const box = boxOf(area.polygon);
    const from = blockOf({ x: box.x0, y: box.y0 });
    const to = blockOf({ x: box.x1, y: box.y1 });
    for (const block of blocks.values()) {
      if (block.bx < from.bx || block.bx > to.bx || block.bz < from.bz || block.bz > to.bz) continue;
      for (const polygon of intersect([area.polygon], [blockSquare(block)])) {
        if (areaOf(polygon) < MIN_AREA) continue;
        block.areas.push({
          kind: area.kind,
          name: area.name,
          rings: toBlockRings(limitHoles(polygon), block),
        });
      }
    }
  }

  for (const p of buildPoints(source, network, finder)) {
    const block = blockAt(blockOf(p.at));
    if (!block) continue;
    const [x, z] = toBlockPoints([p.at], block) as [number, number];
    block.points.push({ kind: p.kind, x, z, heading: p.heading, node: p.node });
  }

  const main = mainNetwork(network.pieces);
  const all = [...blocks.values()];
  return {
    output: {
      cityId: city.id,
      sourceDate: osm.timestamp,
      attribution: counts.footprint > 0 ? [OSM_CREDIT, FOOTPRINT_CREDIT] : [OSM_CREDIT],
      blocks: all,
      spawns: placeSpawns(city, main.nodes, finder),
    },
    report: {
      buildings: {
        osm: counts.osm,
        footprints: counts.footprint,
        passages: cleared.passages,
        trimmed: cleared.trimmed,
        dropped: cleared.dropped,
      },
      roads: network.pieces.length,
      areas: all.reduce((n, b) => n + b.areas.length, 0),
      points: all.reduce((n, b) => n + b.points.length, 0),
      connected: main.share,
    },
  };
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] extends readonly (infer U)[] ? U[] : T[K] };
type MutableBlock = Mutable<BlockData>;

const keyOf = ({ bx, bz }: BlockIndex): string => `${bx},${bz}`;
const emptyBlock = ({ bx, bz }: BlockIndex): MutableBlock => ({
  bx,
  bz,
  buildings: [],
  roads: [],
  areas: [],
  points: [],
});

/** The format counts rings in one byte. The largest holes stay. */
function limitHoles(polygon: Polygon): Polygon {
  if (polygon.length <= MAX_HOLES + 1) return polygon;
  const holes = polygon.slice(1).sort((a, b) => areaOf([b]) - areaOf([a]));
  return [polygon[0]!, ...holes.slice(0, MAX_HOLES)];
}

/** The longest connected set of drivable roads. */
function mainNetwork(pieces: readonly RoadPiece[]): { nodes: ReadonlySet<number>; share: number } {
  const parent = new Map<number, number>();
  const find = (n: number): number => {
    let root = n;
    while (parent.has(root)) root = parent.get(root)!;
    if (root !== n) parent.set(n, root);
    return root;
  };
  const drivable = pieces.filter((p) => isDrivable(p.class));
  for (const p of drivable) {
    const a = find(p.startNode);
    const b = find(p.endNode);
    if (a !== b) parent.set(a, b);
  }
  const lengths = new Map<number, number>();
  let total = 0;
  for (const p of drivable) {
    const root = find(p.startNode);
    const length = lengthOf(p);
    lengths.set(root, (lengths.get(root) ?? 0) + length);
    total += length;
  }
  const [root, length] = [...lengths].reduce((best, next) => (next[1] > best[1] ? next : best), [-1, 0]);
  const nodes = new Set(
    drivable.filter((p) => find(p.startNode) === root).flatMap((p) => [p.startNode, p.endNode]),
  );
  return { nodes, share: total > 0 ? length / total : 0 };
}

function lengthOf(p: RoadPiece): number {
  let length = 0;
  for (let i = 1; i < p.line.length; i++) {
    length += Math.hypot(p.line[i]!.x - p.line[i - 1]!.x, p.line[i]!.y - p.line[i - 1]!.y);
  }
  return length;
}

/** On a street that leads somewhere, in the right-hand lane, facing the way traffic goes. */
function placeSpawns(city: CityConfig, mainNodes: ReadonlySet<number>, finder: RoadFinder): SpawnPoint[] {
  const { toWorld } = createProjection(city.center);
  return city.spawns.map(({ id, name, ...place }) => {
    const { x, z } = toWorld(place);
    const near = finder.nearest(
      { x: toUnits(x), y: toUnits(z) },
      SPAWN_REACH,
      (r) => r.class <= RoadClass.Residential && !r.tunnel && !r.passage && mainNodes.has(r.startNode),
    );
    if (!near) throw new Error(`Spawn "${id}" of ${city.id} has no street within ${SPAWN_REACH} m`);
    const right = near.road.oneway ? 0 : near.road.width / 4;
    return {
      id,
      name,
      x: snapToGrid(toMeters(near.at.x) + Math.cos(near.heading) * right),
      z: snapToGrid(toMeters(near.at.y) + Math.sin(near.heading) * right),
      heading: near.heading,
    };
  });
}
