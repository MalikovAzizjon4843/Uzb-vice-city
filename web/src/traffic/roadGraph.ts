import type { MapPoint, Road } from '../contracts/block';
import { NO_NODE, PointKind, RoadClass } from '../contracts/block';
import { blockOrigin, headingOf } from '../contracts/geo';
import type { LoadedBlock } from '../contracts/world';
import type { SignalApproach } from './signals';
import { findSignals } from './signals';
import { Path, cutLine, distanceToLine, lineLength, offsetLine, reverseLine } from './path';

/** Roads of all loaded blocks as one graph, with lanes for cars and turns between them. */

/** km/h for roads without a limit, by class. */
const DEFAULT_LIMIT: Readonly<Partial<Record<RoadClass, number>>> = {
  [RoadClass.Motorway]: 90,
  [RoadClass.Trunk]: 70,
  [RoadClass.Primary]: 60,
  [RoadClass.Secondary]: 60,
  [RoadClass.Tertiary]: 50,
  [RoadClass.Residential]: 40,
};
/** Two cars pass each other only on a road at least this wide. */
const MIN_TWO_WAY_WIDTH = 4.5;
const MIN_ONE_WAY_WIDTH = 2.6;
/** Paths closer than this cannot be used at the same time. */
const CONFLICT_DISTANCE = 2.2;
/** Between a stop line and the crossing roadway, with and without a pedestrian crossing in between. */
const SIGNAL_SETBACK = 4.6;
const PLAIN_SETBACK = 1;
/** The map often has a light and its crossing as two points this close to each other. */
const CROSSING_REACH = 20;

export type Turn = 'straight' | 'left' | 'right' | 'back';

/** Roads that traffic uses. Yards and lanes too narrow for two cars are left to the player. */
export function hasTraffic(road: Road): boolean {
  const { class: c, oneway, width } = road;
  if (c > RoadClass.Residential && c !== RoadClass.Living) return false;
  return width >= (oneway ? MIN_ONE_WAY_WIDTH : MIN_TWO_WAY_WIDTH);
}

export function speedLimitOf(road: Road): number {
  return (road.speedLimit || (DEFAULT_LIMIT[road.class] ?? 20)) / 3.6;
}

/** One end of a road, seen from its node. */
export interface Arm {
  readonly node: GraphNode;
  readonly edge: Edge;
  readonly atStart: boolean;
  /** Unit direction away from the node. */
  readonly dx: number;
  readonly dz: number;
  readonly heading: number;
}

export interface GraphNode {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  /** Clockwise. */
  readonly arms: Arm[];
  /** The map has a pedestrian crossing or a traffic light here. */
  crossing: boolean;
  signal: boolean;
  /** Lights that cars see when they come along an arm. */
  approaches: ReadonlyMap<Arm, SignalApproach>;
  /** The light of a marked crossing that stands a few metres away from it. */
  crossingLight: SignalApproach | null;
  /** People use such a crossing instead of walking over the road at the light itself. */
  crossingNearby: boolean;
  moves: Movement[] | null;
}

export interface Edge {
  readonly road: Road;
  readonly block: LoadedBlock;
  /** World metres. */
  readonly points: readonly number[];
  readonly length: number;
  readonly traffic: boolean;
  readonly start: Arm;
  readonly end: Arm;
  /** Lanes from start to end, then lanes back. Built when first asked for. */
  lanes: readonly [readonly Lane[], readonly Lane[]] | null;
}

interface PieceBase {
  readonly path: Path;
  /** Highest speed, m/s. */
  readonly speed: number;
  /** False after the road was unloaded or its junction changed. */
  alive: boolean;
}

export interface Lane extends PieceBase {
  readonly kind: 'lane';
  readonly edge: Edge;
  readonly forward: boolean;
  /** 0 is next to the centre line. */
  readonly index: number;
  readonly width: number;
  /** The arm a car arrives by at the end of the lane. */
  readonly arrival: Arm;
}

/** The way through a junction from one lane to another. */
export interface Movement extends PieceBase {
  readonly kind: 'move';
  readonly node: GraphNode;
  readonly from: Lane;
  readonly to: Lane;
  readonly turn: Turn;
  readonly conflicts: Set<Movement>;
  readonly approach: SignalApproach | null;
}

export type Piece = Lane | Movement;

export function armsWithTraffic(node: GraphNode): Arm[] {
  return node.arms.filter((a) => a.edge.traffic);
}

/** Lanes that leave the node along an arm. */
export function lanesOut(arm: Arm): readonly Lane[] {
  return lanesOf(arm.edge)[arm.atStart ? 0 : 1];
}

export function lanesIn(arm: Arm): readonly Lane[] {
  return lanesOf(arm.edge)[arm.atStart ? 1 : 0];
}

export class RoadGraph {
  readonly nodes = new Map<number, GraphNode>();
  readonly edges = new Map<Road, Edge>();
  approaches: readonly SignalApproach[] = [];
  /** Grows with every change. */
  version = 0;
  readonly #blocks = new Set<LoadedBlock>();
  #nextLooseNode = -1;

  /** Adds and removes whole blocks. Everything far from a changed border keeps its objects. */
  update(blocks: Iterable<LoadedBlock>): boolean {
    const wanted = new Set(blocks);
    const touched = new Set<GraphNode>();
    let changed = false;
    for (const block of this.#blocks) {
      if (wanted.has(block)) continue;
      changed = true;
      this.#blocks.delete(block);
      for (const road of block.roads) this.#removeRoad(road, touched);
    }
    for (const block of wanted) {
      if (this.#blocks.has(block)) continue;
      changed = true;
      this.#blocks.add(block);
      for (const road of block.roads) this.#addRoad(block, road, touched);
      for (const p of block.points) this.#markNode(p);
    }
    if (!changed) return false;
    for (const node of touched) {
      if (node.arms.length === 0) this.nodes.delete(node.id);
      else node.arms.sort((a, b) => a.heading - b.heading);
    }
    this.#updateSignals(touched);
    for (const node of touched) resetNode(node);
    this.version++;
    return true;
  }

  #updateSignals(touched: Set<GraphNode>): void {
    this.approaches = findSignals(this.nodes.values());
    const byNode = new Map<GraphNode, Map<Arm, SignalApproach>>();
    for (const a of this.approaches) {
      const map = byNode.get(a.arm.node) ?? new Map<Arm, SignalApproach>();
      byNode.set(a.arm.node, map.set(a.arm, a));
    }
    for (const node of this.nodes.values()) {
      const next = byNode.get(node) ?? new Map<Arm, SignalApproach>();
      const same =
        next.size === node.approaches.size &&
        [...next].every(([arm, a]) => {
          const old = node.approaches.get(arm);
          return old?.phase === a.phase && old.plan.key === a.plan.key && old.plan.phases === a.plan.phases && old.plan.span === a.plan.span;
        });
      if (same) continue;
      node.approaches = next;
      touched.add(node);
    }
    for (const node of this.nodes.values()) {
      node.crossingLight = null;
      node.crossingNearby = false;
    }
    for (const approach of this.approaches) {
      const { node } = approach.arm;
      const crossing = node.crossing ? null : crossingNear(node);
      if (!crossing) continue;
      node.crossingNearby = true;
      crossing.crossingLight = approach;
    }
  }

  #addRoad(block: LoadedBlock, road: Road, touched: Set<GraphNode>): void {
    if (road.class === RoadClass.Rail || road.class === RoadClass.Tram) return;
    const origin = blockOrigin(block);
    const points: number[] = [];
    for (let i = 0; i < road.points.length; i += 2) {
      const x = road.points[i]! + origin.x, z = road.points[i + 1]! + origin.z;
      if (points.length === 0 || Math.hypot(x - points.at(-2)!, z - points.at(-1)!) > 0.01) points.push(x, z);
    }
    if (points.length < 4) return;
    const from = this.#node(road.startNode, points[0]!, points[1]!);
    const to = this.#node(road.endNode, points.at(-2)!, points.at(-1)!);
    const edge = { road, block, points, length: lineLength(points), traffic: hasTraffic(road), lanes: null } as unknown as {
      -readonly [K in keyof Edge]: Edge[K];
    };
    edge.start = makeArm(from, edge, true);
    edge.end = makeArm(to, edge, false);
    from.arms.push(edge.start);
    to.arms.push(edge.end);
    touched.add(from).add(to);
    this.edges.set(road, edge);
  }

  #removeRoad(road: Road, touched: Set<GraphNode>): void {
    const edge = this.edges.get(road);
    if (!edge) return;
    this.edges.delete(road);
    dropLanes(edge);
    for (const arm of [edge.start, edge.end]) {
      arm.node.arms.splice(arm.node.arms.indexOf(arm), 1);
      touched.add(arm.node);
    }
  }

  #markNode(p: MapPoint): void {
    const node = p.node === NO_NODE ? undefined : this.nodes.get(p.node);
    if (!node) return;
    if (p.kind === PointKind.Crossing) node.crossing = true;
    if (p.kind === PointKind.TrafficSignal) node.signal = true;
  }

  #node(id: number, x: number, z: number): GraphNode {
    const key = id === NO_NODE ? this.#nextLooseNode-- : id;
    let node = this.nodes.get(key);
    if (!node) {
      node = { id: key, x, z, arms: [], crossing: false, signal: false, approaches: new Map(), crossingLight: null, crossingNearby: false, moves: null };
      this.nodes.set(key, node);
    }
    return node;
  }
}

/** The closest marked crossing along the road, not beyond a junction. */
function crossingNear(node: GraphNode): GraphNode | null {
  const arms = armsWithTraffic(node);
  if (arms.length > 2) return null;
  let best: GraphNode | null = null;
  let distance = CROSSING_REACH;
  for (const first of arms) {
    let arm = first;
    for (let walked = arm.edge.length; walked < distance; walked += arm.edge.length) {
      const far = arm.atStart ? arm.edge.end : arm.edge.start;
      if (far.node.crossing && far.node.approaches.size === 0) {
        best = far.node;
        distance = walked;
        break;
      }
      const next = armsWithTraffic(far.node);
      const onward = next.find((a) => a !== far);
      if (next.length !== 2 || !onward) break;
      arm = onward;
    }
  }
  return best;
}

function makeArm(node: GraphNode, edge: Pick<Edge, 'points'>, atStart: boolean): Arm {
  // Two metres in, because the first segment is often a tiny one with a random direction.
  const line = cutLine(atStart ? edge.points : reverseLine(edge.points), 0, 3);
  const dx = line.at(-2)! - line[0]!, dz = line.at(-1)! - line[1]!;
  const length = Math.hypot(dx, dz) || 1;
  return { node, edge: edge as Edge, atStart, dx: dx / length, dz: dz / length, heading: headingOf(dx, dz) };
}

function dropLanes(edge: Edge): void {
  for (const lane of edge.lanes?.flat() ?? []) lane.alive = false;
  edge.lanes = null;
}

function resetNode(node: GraphNode): void {
  const drop = (n: GraphNode): void => {
    for (const m of n.moves ?? []) m.alive = false;
    n.moves = null;
  };
  drop(node);
  for (const { edge } of node.arms) {
    dropLanes(edge);
    // Their turns lead to lanes that no longer exist.
    drop(edge.start.node);
    drop(edge.end.node);
  }
}

/** Distance from the node along an arm to where another road's edge crosses this one's. */
export function clearanceOf(arm: Arm, other: Arm, halfWidth: number, otherHalfWidth: number): number {
  const cos = arm.dx * other.dx + arm.dz * other.dz;
  const sin = Math.abs(arm.dx * other.dz - arm.dz * other.dx);
  if (cos < -0.87 && sin < 0.5) return 0;
  return Math.min(20, (otherHalfWidth + halfWidth * Math.max(0, cos)) / Math.max(sin, 0.35));
}

/** Where lanes stop before the node. */
function trimOf(arm: Arm): number {
  const { node, edge } = arm;
  const arms = armsWithTraffic(node);
  const signalled = node.approaches.has(arm);
  if (arms.length < 2) return Math.min(6, edge.length * 0.45);
  const half = edge.road.width / 2;
  let trim: number;
  if (arms.length === 2) {
    const other = arms[0] === arm ? arms[1]! : arms[0]!;
    const straight = arm.dx * other.dx + arm.dz * other.dz < -0.98;
    const same = lanesSame(edge.road, other.edge.road, arm.atStart !== other.atStart);
    trim = signalled ? SIGNAL_SETBACK : straight && same ? 0 : 3 + clearanceOf(arm, other, half, other.edge.road.width / 2);
  } else {
    const clear = Math.max(...arms.map((o) => (o === arm ? 0 : clearanceOf(arm, o, half, o.edge.road.width / 2))));
    trim = clear + (signalled ? SIGNAL_SETBACK : PLAIN_SETBACK);
  }
  return Math.min(trim, edge.length * 0.45);
}

function lanesSame(a: Road, b: Road, sameDirection: boolean): boolean {
  return a.lanes === b.lanes && a.oneway === b.oneway && Math.abs(a.width - b.width) < 0.3 && (sameDirection || a.lanes % 2 === 0);
}

export function lanesOf(edge: Edge): readonly [readonly Lane[], readonly Lane[]] {
  if (edge.lanes) return edge.lanes;
  if (!edge.traffic) return (edge.lanes = [[], []]);
  const { road, points, length } = edge;
  const count = Math.max(1, road.lanes);
  // The same split as the painted centre line, see world/build/ground.ts.
  const back = road.oneway ? 0 : Math.max(1, Math.floor(count / 2));
  const ahead = road.oneway ? count : Math.max(1, count - Math.floor(count / 2));
  const width = road.width / (ahead + back);
  const centre = back * width - road.width / 2;
  const line = cutLine(points, trimOf(edge.start), length - trimOf(edge.end));
  const speed = speedLimitOf(road);
  const make = (forward: boolean, index: number): Lane => {
    const right = centre + (forward ? index + 0.5 : -index - 0.5) * width;
    const moved = offsetLine(line, right);
    return {
      kind: 'lane', edge, forward, index, width, speed, alive: true,
      arrival: forward ? edge.end : edge.start,
      path: new Path(forward ? moved : reverseLine(moved)),
    };
  };
  const list = (forward: boolean, n: number): Lane[] => Array.from({ length: n }, (_, i) => make(forward, i));
  return (edge.lanes = [list(true, ahead), list(false, back)]);
}

export function movesOf(node: GraphNode): readonly Movement[] {
  if (node.moves) return node.moves;
  const arms = armsWithTraffic(node);
  const moves: Movement[] = [];
  for (const arm of arms) {
    const incoming = lanesIn(arm);
    for (const from of incoming) {
      const all = arms
        .filter((out) => (out !== arm || arms.length === 1) && lanesOut(out).length > 0)
        .map((out) => ({ out, turn: turnBetween(arm, out) }));
      const allowed = all.filter(({ turn }) => laneAllows(turn, from.index, incoming.length));
      for (const { out, turn } of allowed.length > 0 ? allowed : all) moves.push(connect(node, from, out, turn));
    }
  }
  for (let i = 0; i < moves.length; i++) {
    for (let j = i + 1; j < moves.length; j++) {
      const a = moves[i]!, b = moves[j]!;
      if (!inConflict(a, b)) continue;
      a.conflicts.add(b);
      b.conflicts.add(a);
    }
  }
  return (node.moves = moves);
}

export function turnBetween(from: Arm, to: Arm): Turn {
  // `from` points away from the junction, so the direction of travel is the opposite.
  const cos = -(from.dx * to.dx + from.dz * to.dz);
  const right = -(from.dx * to.dz - from.dz * to.dx);
  if (cos > 0.8) return 'straight';
  if (from === to || cos < -0.94) return 'back';
  return right > 0 ? 'right' : 'left';
}

function laneAllows(turn: Turn, index: number, lanes: number): boolean {
  if (turn === 'straight') return true;
  if (turn === 'right') return index === lanes - 1;
  return turn === 'left' && index === 0;
}

function connect(node: GraphNode, from: Lane, out: Arm, turn: Turn): Movement {
  const lanes = lanesOut(out);
  const index = turn === 'right' ? lanes.length - 1 : turn === 'straight' ? Math.min(from.index, lanes.length - 1) : 0;
  const to = lanes[index]!;
  const a = from.path.at(from.path.length, { x: 0, z: 0, dx: 0, dz: 0 });
  const b = to.path.at(0, { x: 0, z: 0, dx: 0, dz: 0 });
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const pull = turn === 'back' ? Math.max(5, distance) : distance * 0.39;
  const points = [a.x, a.z];
  const steps = distance < 0.5 && turn !== 'back' ? 1 : turn === 'straight' ? 6 : 12;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
    points.push(
      w0 * a.x + w1 * (a.x + a.dx * pull) + w2 * (b.x - b.dx * pull) + w3 * b.x,
      w0 * a.z + w1 * (a.z + a.dz * pull) + w2 * (b.z - b.dz * pull) + w3 * b.z,
    );
  }
  // Two lanes that touch still need a direction in between.
  if (distance < 1e-3) points.splice(2, 2, a.x + a.dx * 1e-3, a.z + a.dz * 1e-3);
  return {
    kind: 'move', node, from, to, turn, alive: true,
    approach: node.approaches.get(from.arrival) ?? null,
    path: new Path(points),
    speed: Math.max(from.speed, to.speed),
    conflicts: new Set(),
  };
}

function inConflict(a: Movement, b: Movement): boolean {
  // From one lane they follow each other instead.
  if (a.from === b.from) return false;
  if (a.to === b.to) return true;
  // Straight past each other on one road.
  if (a.turn === 'straight' && b.turn === 'straight' && a.from.edge === b.to.edge && a.to.edge === b.from.edge) return false;
  if (a.from.edge === b.from.edge && a.from.forward === b.from.forward && a.to.edge === b.to.edge) return false;
  const close = (p: Path, q: Path): boolean => {
    for (let i = 0; i < p.points.length; i += 2) {
      if (distanceToLine(q.points, p.points[i]!, p.points[i + 1]!) < CONFLICT_DISTANCE) return true;
    }
    return false;
  };
  return close(a.path, b.path) || close(b.path, a.path) || cross(a.path.points, b.path.points);
}

function cross(p: readonly number[], q: readonly number[]): boolean {
  const side = (ax: number, az: number, bx: number, bz: number, x: number, z: number): number =>
    (bx - ax) * (z - az) - (bz - az) * (x - ax);
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [ax, az, bx, bz] = [p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!];
    for (let j = 0; j + 3 < q.length; j += 2) {
      const [cx, cz, dx, dz] = [q[j]!, q[j + 1]!, q[j + 2]!, q[j + 3]!];
      if (side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0) {
        return true;
      }
    }
  }
  return false;
}
