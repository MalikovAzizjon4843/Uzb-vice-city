import type { Arm, Edge, GraphNode } from './roadGraph';
import { armsWithTraffic } from './roadGraph';

/** Traffic lights. The state is a pure function of time, so nothing has to be stored or synchronised. */

/** Lights closer than this belong to one junction and share a plan... */
const JUNCTION_REACH = 75;
/** ...unless the junction would become larger than this. */
const JUNCTION_SPAN = 130;
/** Roads shorter than this between two nodes of a junction are inside it. */
const INNER_ROAD = 45;
/** How far a light on an approach may stand from the junction it controls. */
const APPROACH_REACH = 40;

const YELLOW = 3;
/** Between two phases, plus a second for every 25 m that cars need to clear. */
const ALL_RED = 2;
const RED_YELLOW = 1.2;
const BLINK = 3;
/** Seconds of green for the main road, the other road, and pedestrians where only one road passes. */
const GREEN = [22, 16] as const;
const WALK = 13;

export interface SignalPlan {
  /** Smallest node id of the junction: the same for every player and every visit. */
  readonly key: number;
  readonly x: number;
  readonly z: number;
  /** 1 at a crossing where only pedestrians have the other phase. */
  readonly phases: 1 | 2;
  /** Greatest distance between two of its lights, metres. */
  readonly span: number;
}

export interface SignalApproach {
  /** Cars arrive along this arm. */
  readonly arm: Arm;
  readonly plan: SignalPlan;
  readonly phase: 0 | 1;
}

export type Light = 'red' | 'redYellow' | 'green' | 'greenBlink' | 'yellow';

export interface LightState {
  readonly light: Light;
  /** Seconds until the light changes from stop to go or back. */
  readonly left: number;
}

export function lightAt(plan: SignalPlan, phase: 0 | 1, time: number): LightState {
  const clear = ALL_RED + Math.min(4, plan.span / 25);
  const first = GREEN[0] + YELLOW + clear;
  const cycle = first + (plan.phases === 2 ? GREEN[1] + YELLOW + clear : WALK);
  // Neighbouring junctions must not switch together.
  const offset = (Math.abs(plan.key) * 7.31) % cycle;
  const start = phase === 0 ? 0 : first;
  const t = (((time + offset - start) % cycle) + cycle) % cycle;
  const green = GREEN[phase];
  if (t < green) return { light: t > green - BLINK ? 'greenBlink' : 'green', left: green - t };
  if (t < green + YELLOW) return { light: 'yellow', left: green + YELLOW - t };
  return { light: cycle - t < RED_YELLOW ? 'redYellow' : 'red', left: cycle - t };
}

export function mayGo(light: Light): boolean {
  return light === 'green' || light === 'greenBlink';
}

/** Groups the lights of the map into junctions and decides which arms each one stops. */
export function findSignals(nodes: Iterable<GraphNode>): SignalApproach[] {
  const lights = [...nodes].filter((n) => n.signal && armsWithTraffic(n).length > 0).sort((a, b) => a.id - b.id);
  const group = new Map<GraphNode, GraphNode[]>();
  for (const seed of lights) {
    if (group.has(seed)) continue;
    const members = [seed];
    group.set(seed, members);
    for (const m of members) {
      for (const other of lights) {
        if (group.has(other) || distance(other, m) > JUNCTION_REACH) continue;
        if (members.some((o) => distance(o, other) > JUNCTION_SPAN)) continue;
        members.push(other);
        group.set(other, members);
      }
    }
  }

  const out: SignalApproach[] = [];
  for (const members of new Set(group.values())) {
    const arms = members.flatMap((node) => stoppedArms(node, group));
    if (arms.length === 0) continue;
    const main = arms.reduce((a, b) => (rank(b.edge) < rank(a.edge) ? b : a));
    const phaseOf = (arm: Arm): 0 | 1 => (Math.abs(arm.dx * main.dx + arm.dz * main.dz) > Math.SQRT1_2 ? 0 : 1);
    const plan: SignalPlan = {
      key: members[0]!.id,
      x: members.reduce((sum, m) => sum + m.x, 0) / members.length,
      z: members.reduce((sum, m) => sum + m.z, 0) / members.length,
      phases: arms.some((a) => phaseOf(a) === 1) ? 2 : 1,
      span: Math.max(...members.flatMap((a) => members.map((b) => distance(a, b)))),
    };
    for (const arm of arms) out.push({ arm, plan, phase: phaseOf(arm) });
  }
  return out;
}

const distance = (a: GraphNode, b: GraphNode): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Smaller is more important: the class first, then the width. */
function rank({ road }: Edge): number {
  return road.class * 100 - road.width;
}

function stoppedArms(node: GraphNode, group: ReadonlyMap<GraphNode, readonly GraphNode[]>): Arm[] {
  const arms = armsWithTraffic(node);
  const arriving = arms.filter((a) => !(a.edge.road.oneway && a.atStart));
  if (arms.length >= 3) {
    // Nobody stops in the middle of a junction made of several nodes.
    return arriving.filter((a) => {
      const other = a.atStart ? a.edge.end.node : a.edge.start.node;
      return !(a.edge.length < INNER_ROAD && other !== node && group.get(other) === group.get(node));
    });
  }
  if (arms.length < 2) return arriving;
  // A light before a junction stops only those who drive towards it.
  return arriving.filter((a) => {
    const ahead = arms.find((o) => o !== a)!;
    return a.edge.road.oneway || junctionDistance(ahead) <= junctionDistance(a);
  });
}

/** Metres along the road to the next real junction, Infinity when there is none within reach. */
function junctionDistance(arm: Arm): number {
  let walked = 0;
  let at = arm;
  while (walked < APPROACH_REACH) {
    walked += at.edge.length;
    const far = at.atStart ? at.edge.end : at.edge.start;
    const next = armsWithTraffic(far.node);
    if (next.length >= 3) return walked <= APPROACH_REACH ? walked : Infinity;
    const onward = next.find((o) => o !== far);
    if (!onward) return Infinity;
    at = onward;
  }
  return Infinity;
}
