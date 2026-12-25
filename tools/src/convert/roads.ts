import type { Road } from '@game/web/contracts/block';
import { isDrivable, RoadClass } from '@game/web/contracts/block';
import type { BlockIndex } from '@game/web/contracts/geo';
import type { OsmWay, Tags } from '../osm/types';
import type { Line, Point } from './geometry';
import { BLOCK_UNITS, blockOf, toUnits } from './geometry';
import type { MapSource } from './source';
import { isYes, nameOf, parseMeters, parseSpeed } from './tags';

type RoadLook = Omit<Road, 'startNode' | 'endNode' | 'points'>;

/** A road between two graph nodes inside one block, in world units. */
export interface RoadPiece extends RoadLook {
  readonly wayId: number;
  readonly block: BlockIndex;
  readonly startNode: number;
  readonly endNode: number;
  readonly line: Line;
  /** The road goes through or under a building. */
  readonly passage: boolean;
}

export interface RoadNetwork {
  readonly pieces: readonly RoadPiece[];
  /** Graph node of an OSM node and its place, when that node is an end of some piece. */
  nodeOf(osmNode: number): { readonly node: number; readonly at: Point } | undefined;
}

/**
 * Road nodes closer together than this become one, and nodes this close to a block border move onto it.
 * Otherwise a node next to a border leaves a piece of a few centimetres that has no usable direction.
 */
const MERGE_DISTANCE = toUnits(0.5);

const CLASSES: Readonly<Record<string, RoadClass>> = {
  motorway: RoadClass.Motorway,
  motorway_link: RoadClass.Motorway,
  trunk: RoadClass.Trunk,
  trunk_link: RoadClass.Trunk,
  primary: RoadClass.Primary,
  primary_link: RoadClass.Primary,
  secondary: RoadClass.Secondary,
  secondary_link: RoadClass.Secondary,
  tertiary: RoadClass.Tertiary,
  tertiary_link: RoadClass.Tertiary,
  unclassified: RoadClass.Residential,
  residential: RoadClass.Residential,
  road: RoadClass.Residential,
  service: RoadClass.Service,
  living_street: RoadClass.Living,
  pedestrian: RoadClass.Pedestrian,
  footway: RoadClass.Footway,
  path: RoadClass.Footway,
  steps: RoadClass.Footway,
  cycleway: RoadClass.Footway,
  track: RoadClass.Track,
};
const RAILWAYS: Readonly<Record<string, RoadClass>> = {
  rail: RoadClass.Rail,
  light_rail: RoadClass.Rail,
  tram: RoadClass.Tram,
};
const UNPAVED = new Set(
  'unpaved compacted gravel fine_gravel pebblestone dirt earth ground grass sand mud clay'.split(' '),
);

/** [two-way lanes, one-way lanes, lane width in metres] when OSM does not say. */
const DEFAULTS: Readonly<Record<RoadClass, readonly [number, number, number]>> = {
  [RoadClass.Motorway]: [4, 3, 3.75],
  [RoadClass.Trunk]: [4, 3, 3.5],
  [RoadClass.Primary]: [4, 3, 3.5],
  [RoadClass.Secondary]: [4, 2, 3.5],
  [RoadClass.Tertiary]: [2, 2, 3.5],
  [RoadClass.Residential]: [2, 1, 3],
  [RoadClass.Service]: [2, 1, 2.5],
  [RoadClass.Living]: [2, 1, 2.5],
  [RoadClass.Pedestrian]: [1, 1, 6],
  [RoadClass.Footway]: [1, 1, 2],
  [RoadClass.Track]: [1, 1, 3],
  [RoadClass.Rail]: [1, 1, 3],
  [RoadClass.Tram]: [1, 1, 3],
};
/** A one-lane road still has room for a car and a kerb. */
const MIN_DRIVABLE_WIDTH = 3.5;

export function classifyRoad(tags: Tags): RoadLook | undefined {
  const highway = tags['highway'];
  const roadClass = highway ? CLASSES[highway] : RAILWAYS[tags['railway'] ?? ''];
  if (roadClass === undefined || tags['area'] === 'yes') return undefined;

  const roundabout = tags['junction'] === 'roundabout' || tags['junction'] === 'circular';
  const oneway = tags['oneway'];
  const isOneway =
    oneway === 'yes' ||
    oneway === '1' ||
    oneway === 'true' ||
    oneway === '-1' ||
    (oneway === undefined && (roundabout || highway === 'motorway'));
  const [twoWayLanes, oneWayLanes, laneWidth] = highway?.endsWith('_link')
    ? [2, 1, 3.5]
    : DEFAULTS[roadClass];
  const tagged = Number(tags['lanes']);
  const lanes =
    Number.isInteger(tagged) && tagged > 0 && tagged <= 16 ? tagged : isOneway ? oneWayLanes : twoWayLanes;
  const measured = parseMeters(tags['width']);
  const guessed = lanes * laneWidth;
  const width = measured && measured >= 1 && measured <= 60 ? measured : guessed;
  const layer = Number(tags['layer'] ?? 0);
  return {
    class: roadClass,
    oneway: isOneway,
    bridge: isYes(tags['bridge']),
    tunnel: isYes(tags['tunnel']) && tags['tunnel'] !== 'building_passage',
    roundabout,
    unpaved: UNPAVED.has(tags['surface'] ?? '') || (roadClass === RoadClass.Track && !tags['surface']),
    lanes,
    layer: Number.isInteger(layer) && Math.abs(layer) <= 10 ? layer : 0,
    width: isDrivable(roadClass) ? Math.max(width, MIN_DRIVABLE_WIDTH) : width,
    speedLimit: parseSpeed(tags['maxspeed']),
    name: nameOf(tags),
  };
}

interface Vertex {
  readonly at: Point;
  /** Graph key: an OSM node, or a place where one way crosses a block border. */
  readonly key: string;
}

/** Splits every road at junctions, signals, crossings and block borders. Keeps only blocks in `isKept`. */
export function buildRoads(source: MapSource, isKept: (block: BlockIndex) => boolean): RoadNetwork {
  const roads: { way: OsmWay; look: RoadLook; refs: number[] }[] = [];
  for (const way of source.ways) {
    const look = classifyRoad(way.tags);
    if (!look) continue;
    // A node missing from the source is left out. That happens only far outside the city.
    const refs = way.refs.filter((ref) => source.point(ref));
    if (way.tags['oneway'] === '-1') refs.reverse();
    if (refs.length >= 2) roads.push({ way, look, refs });
  }

  const places = new Map<number, Point>();
  const placeOf = (id: number): Point => {
    let at = places.get(id);
    if (!at) {
      const { x, y } = source.point(id)!;
      places.set(id, (at = { x: toBorder(x), y: toBorder(y) }));
    }
    return at;
  };
  const sameAs = new Map<number, number>();
  const find = (id: number): number => {
    let root = id;
    while (sameAs.has(root)) root = sameAs.get(root)!;
    return root;
  };
  for (const { refs } of roads) {
    for (let i = 1; i < refs.length; i++) {
      const a = find(refs[i - 1]!);
      const b = find(refs[i]!);
      if (a === b || distance(placeOf(a), placeOf(b)) >= MERGE_DISTANCE) continue;
      // The one on a border stays, so that the piece on the other side does not become a sliver again.
      const keepB = onBorder(placeOf(a)) === onBorder(placeOf(b)) ? b < a : onBorder(placeOf(b));
      if (keepB) sameAs.set(a, b);
      else sameAs.set(b, a);
    }
  }
  for (const road of roads) road.refs = road.refs.map(find).filter((id, i, all) => id !== all[i - 1]);

  const splits = new Set<number>();
  const seen = new Set<number>();
  for (const { refs } of roads) {
    refs.forEach((id, i) => {
      if (i === 0 || i === refs.length - 1 || seen.has(id)) splits.add(id);
      seen.add(id);
    });
  }
  for (const node of source.taggedNodes) {
    if (isRoadStop(node.tags) && seen.has(find(node.id))) splits.add(find(node.id));
  }

  const ids = new Map<string, number>();
  const idOf = (key: string): number => {
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = ids.size));
    return id;
  };
  const pieces: RoadPiece[] = [];
  for (const { way, look, refs } of roads) {
    if (refs.length < 2) continue;
    const vertices = refs.map((id): Vertex => ({ at: placeOf(id), key: `n${id}` }));
    const isSplit = (v: Vertex, i: number): boolean => splits.has(refs[i]!) || onBorder(v.at);
    for (const run of cutLine(vertices, isSplit, `w${way.id}`)) {
      const block = blockOfRun(run);
      if (!isKept(block)) continue;
      pieces.push({
        ...look,
        wayId: way.id,
        block,
        startNode: idOf(run[0]!.key),
        endNode: idOf(run.at(-1)!.key),
        line: run.map((v) => v.at),
        passage: way.tags['tunnel'] === 'building_passage' || isYes(way.tags['covered']),
      });
    }
  }
  const nodeOf: RoadNetwork['nodeOf'] = (osmNode) => {
    const id = find(osmNode);
    const node = ids.get(`n${id}`);
    return node === undefined ? undefined : { node, at: placeOf(id) };
  };
  return { pieces, nodeOf };
}

export function isRoadStop(tags: Tags): boolean {
  return tags['highway'] === 'traffic_signals' || tags['highway'] === 'crossing';
}

/** Cuts a polyline at chosen vertices and at every block border it crosses. */
function cutLine(
  vertices: readonly Vertex[],
  isSplit: (v: Vertex, i: number) => boolean,
  keyPrefix: string,
): Vertex[][] {
  const runs: Vertex[][] = [];
  let run: Vertex[] = [vertices[0]!];
  const add = (v: Vertex, split: boolean): void => {
    // A cut can round to the place of the vertex before it. Then that vertex is on the border already.
    if (samePlace(run.at(-1)!.at, v.at)) return;
    run.push(v);
    if (split) {
      runs.push(run);
      run = [v];
    }
  };
  for (let i = 1; i < vertices.length; i++) {
    const a = vertices[i - 1]!.at;
    const b = vertices[i]!;
    for (const at of borderCrossings(a, b.at)) {
      if (!samePlace(at, b.at)) add({ at, key: `${keyPrefix}:${at.x},${at.y}` }, true);
    }
    add(b, i === vertices.length - 1 || isSplit(b, i));
  }
  return runs;
}

/** Where a segment crosses block borders, from `a` to `b`, without its own ends. */
function borderCrossings(a: Point, b: Point): Point[] {
  const cuts: { t: number; at: Point }[] = [];
  const collect = (from: number, to: number, at: (t: number, line: number) => Point): void => {
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    for (let line = (Math.floor(low / BLOCK_UNITS) + 1) * BLOCK_UNITS; line < high; line += BLOCK_UNITS) {
      const t = (line - from) / (to - from);
      cuts.push({ t, at: at(t, line) });
    }
  };
  collect(a.x, b.x, (t, x) => ({ x, y: Math.round(a.y + (b.y - a.y) * t) }));
  collect(a.y, b.y, (t, y) => ({ x: Math.round(a.x + (b.x - a.x) * t), y }));
  return cuts.sort((p, q) => p.t - q.t).map((c) => c.at);
}

function blockOfRun(run: readonly Vertex[]): BlockIndex {
  // Only the ends of a run can be on a border, so the middle of any segment is inside the block.
  const a = run[0]!.at;
  const b = run[1]!.at;
  return blockOf({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
}

function onBorder(p: Point): boolean {
  return p.x % BLOCK_UNITS === 0 || p.y % BLOCK_UNITS === 0;
}

function samePlace(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Moves a coordinate that is almost on a block border onto it. */
function toBorder(v: number): number {
  const border = Math.round(v / BLOCK_UNITS) * BLOCK_UNITS;
  return Math.abs(v - border) < MERGE_DISTANCE ? border : v;
}
