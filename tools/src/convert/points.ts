import { isDrivable, NO_NODE, PointKind } from '@game/web/contracts/block';
import { headingOf } from '@game/web/contracts/geo';
import type { Tags } from '../osm/types';
import type { Point } from './geometry';
import { centroid, toUnits } from './geometry';
import type { RoadNetwork } from './roads';
import type { RoadFinder } from './roadFinder';
import type { MapSource } from './source';

export interface PlacedPoint {
  readonly kind: PointKind;
  readonly at: Point;
  readonly heading: number;
  readonly node: number;
}

const TREE_STEP = 8;

function classifyPoint(tags: Tags): PointKind | undefined {
  if (tags['natural'] === 'tree') return PointKind.Tree;
  if (tags['highway'] === 'street_lamp') return PointKind.StreetLamp;
  if (tags['highway'] === 'traffic_signals') return PointKind.TrafficSignal;
  if (tags['highway'] === 'crossing') return PointKind.Crossing;
  if (tags['highway'] === 'bus_stop') return PointKind.BusStop;
  if (tags['amenity'] === 'fountain') return PointKind.Fountain;
  if (tags['amenity'] === 'fuel') return PointKind.Fuel;
  return undefined;
}

/**
 * Heading: along the road for signals and crossings, towards the nearest road for lamps, stops and
 * filling stations, 0 for the rest.
 */
export function buildPoints(source: MapSource, network: RoadNetwork, roads: RoadFinder): PlacedPoint[] {
  const out: PlacedPoint[] = [];
  const used = new Set<string>();
  const add = (kind: PointKind, at: Point, node = NO_NODE): void => {
    const key = `${kind}:${at.x},${at.y}`;
    if (used.has(key)) return;
    used.add(key);
    out.push({ kind, at, node, heading: headingFor(kind, at) });
  };
  const headingFor = (kind: PointKind, at: Point): number => {
    if (kind === PointKind.Tree || kind === PointKind.Fountain) return 0;
    const near = roads.nearest(at, 60, (r) => isDrivable(r.class));
    if (!near) return 0;
    if (kind === PointKind.TrafficSignal || kind === PointKind.Crossing) return near.heading;
    const dx = near.at.x - at.x;
    const dz = near.at.y - at.y;
    return dx === 0 && dz === 0 ? near.heading : headingOf(dx, dz);
  };

  for (const { id, tags, at } of source.taggedNodes) {
    const kind = classifyPoint(tags);
    if (kind === undefined) continue;
    const onRoad = network.nodeOf(id);
    add(kind, onRoad?.at ?? at, onRoad?.node);
  }
  for (const { tags, polygons } of source.areas) {
    const kind = classifyPoint(tags);
    if (kind === PointKind.Fountain || kind === PointKind.Fuel) add(kind, centroid(polygons[0]!));
  }
  for (const way of source.ways) {
    const line = way.tags['natural'] === 'tree_row' ? source.line(way.refs) : undefined;
    if (line) for (const at of alongLine(line, toUnits(TREE_STEP))) add(PointKind.Tree, at);
  }
  return out;
}

/** Evenly spaced points, from the first point of the line. */
function alongLine(line: readonly Point[], step: number): Point[] {
  const out: Point[] = [];
  let next = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    for (; next < length; next += step) {
      const t = next / length;
      out.push({ x: Math.round(a.x + (b.x - a.x) * t), y: Math.round(a.y + (b.y - a.y) * t) });
    }
    next -= length;
  }
  return out;
}
