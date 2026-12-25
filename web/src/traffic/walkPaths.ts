import { RoadClass } from '../contracts/block';
import { Path, cutLine, offsetLine } from './path';
import type { Arm, Edge, GraphNode } from './roadGraph';

/**
 * Where people walk. Around a node, arms are sorted clockwise, and corner k lies between arm k and arm k+1.
 * A pavement leads from corner to corner along a road, and a crosswalk crosses one arm between its corners.
 */

/** From the kerb to the middle of the pavement. */
const PAVEMENT_MIDDLE = 1.6;
const MAX_CORNER = 18;
/** Wider roads are crossed only at lights and marked crossings. */
const FREE_CROSSING_WIDTH = 9;

export interface Crosswalk {
  readonly arm: Arm;
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

export interface Pavement {
  readonly edge: Edge;
  /** To the right of the direction from start to end, or to the left. */
  readonly right: boolean;
  /** From the start node to the end node. */
  readonly path: Path;
  /** A wall stands in the way. Null until somebody looks. */
  blocked: boolean | null;
}

export function isWalkable(edge: Edge): boolean {
  const { class: c, tunnel } = edge.road;
  return c !== RoadClass.Motorway && c !== RoadClass.Trunk && !tunnel;
}

export function isFootway(edge: Edge): boolean {
  return edge.road.class === RoadClass.Footway || edge.road.class === RoadClass.Pedestrian;
}

/** Distance from the centre line to the line that people follow. */
function walkOffset(edge: Edge): number {
  const half = edge.road.width / 2;
  if (isFootway(edge)) return Math.max(0.4, half * 0.5);
  return edge.road.class <= RoadClass.Residential && !edge.road.unpaved ? half + PAVEMENT_MIDDLE : half + 0.4;
}

export function walkArms(node: GraphNode): Arm[] {
  return node.arms.filter((a) => isWalkable(a.edge));
}

/** World position of corner k, between `arms[k]` and the next arm clockwise. */
export function cornerAt(node: GraphNode, arms: readonly Arm[], k: number): { x: number; z: number } {
  const a = arms[k]!, b = arms[(k + 1) % arms.length]!;
  const oa = walkOffset(a.edge), ob = walkOffset(b.edge);
  const reach = Math.max(oa, ob);
  // Right of an arm that leaves the node, and left of the next one.
  const rx = -a.dz * oa, rz = a.dx * oa, lx = b.dz * ob, lz = -b.dx * ob;
  let turn = b.heading - a.heading;
  if (turn <= 0) turn += Math.PI * 2;
  let x: number, z: number;
  if (arms.length === 1 || turn > 6.1) {
    // Around the end of a road.
    x = -(a.dx + b.dx) * 0.5 * reach;
    z = -(a.dz + b.dz) * 0.5 * reach;
  } else if (Math.abs(turn - Math.PI) < 0.35) {
    x = (rx + lx) / 2;
    z = (rz + lz) / 2;
  } else {
    // Where the two pavement lines meet: r + t * a = l + u * b.
    const det = a.dx * b.dz - a.dz * b.dx;
    const t = ((lx - rx) * b.dz - (lz - rz) * b.dx) / det;
    x = rx + a.dx * t;
    z = rz + a.dz * t;
    const length = Math.hypot(x, z);
    if (length > MAX_CORNER) {
      x *= MAX_CORNER / length;
      z *= MAX_CORNER / length;
    }
  }
  return { x: node.x + x, z: node.z + z };
}

export function crosswalkOf(arm: Arm): Crosswalk | null {
  const arms = walkArms(arm.node);
  const k = arms.indexOf(arm);
  if (k < 0 || arms.length < 2) return null;
  const a = cornerAt(arm.node, arms, (k + arms.length - 1) % arms.length), b = cornerAt(arm.node, arms, k);
  return { arm, ax: a.x, az: a.z, bx: b.x, bz: b.z };
}

/** `free` needs no waiting, `gap` waits for a gap between cars, `light` waits for red. Null: not here. */
export function crossingRule(arm: Arm): 'free' | 'gap' | 'light' | null {
  if (isFootway(arm.edge)) return 'free';
  if (arm.node.crossingNearby) return null;
  if (arm.node.crossingLight) return 'light';
  // Also on the far side: a road that only leaves the junction, or goes on behind the light.
  if (arm.node.approaches.size > 0) return 'light';
  if (arm.node.crossing) return 'gap';
  return arm.edge.road.width <= FREE_CROSSING_WIDTH ? 'gap' : null;
}

export class Pavements {
  readonly #paths = new Map<Edge, readonly [Pavement, Pavement]>();

  /** Forget everything when the graph changes. */
  clear(): void {
    this.#paths.clear();
  }

  of(edge: Edge): readonly [left: Pavement, right: Pavement] {
    let pair = this.#paths.get(edge);
    if (!pair) this.#paths.set(edge, (pair = [this.#build(edge, false), this.#build(edge, true)]));
    return pair;
  }

  #build(edge: Edge, right: boolean): Pavement {
    const side = right ? 1 : -1;
    // Seen from the end node, the right side of the road is on the left.
    const from = cornerBeside(edge.start, right), to = cornerBeside(edge.end, !right);
    const along = (arm: Arm, p: { x: number; z: number }): number =>
      Math.max(0, (p.x - arm.node.x) * arm.dx + (p.z - arm.node.z) * arm.dz);
    const a = along(edge.start, from), b = along(edge.end, to);
    const middle = a + b < edge.length - 1 ? offsetLine(cutLine(edge.points, a + 0.3, edge.length - b - 0.3), walkOffset(edge) * side) : [];
    const points = [from.x, from.z, ...middle, to.x, to.z];
    // Next to an ordinary corner the line repeats it. At the end of a road the corner is far from the line.
    const near = (i: number, j: number): boolean => Math.hypot(points[i]! - points[j]!, points[i + 1]! - points[j + 1]!) < 1;
    if (middle.length > 0 && near(points.length - 4, points.length - 2)) points.splice(-4, 2);
    if (points.length > 4 && near(2, 0)) points.splice(2, 2);
    return { edge, right, path: new Path(points), blocked: null };
  }
}

/** The corner on one side of an arm, looking away from the node. */
function cornerBeside(arm: Arm, right: boolean): { x: number; z: number } {
  const arms = walkArms(arm.node);
  const k = arms.indexOf(arm);
  return cornerAt(arm.node, arms, right ? k : (k + arms.length - 1) % arms.length);
}

