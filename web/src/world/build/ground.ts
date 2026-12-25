import type { Area, BlockData, Road } from '../../contracts/block';
import { AreaKind, NO_NODE, PointKind, RoadClass, isDrivable } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { signedArea } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import type { Rgb } from './meshWriter';
import { MeshWriter } from './meshWriter';
import type { MeshData } from './payload';
import { distanceToSegment, triangulate } from './polygon';

/**
 * Everything flat lies exactly at y = 0 and is drawn in index order without depth (see materials.ts),
 * so what is added later covers what was added before.
 */

/** Tens digit of the marking code: code = style * 16 + lanes. */
export const Marking = { None: 0, TwoWay: 1, OneWay: 2, Simple: 3, Rail: 4, Tram: 5, Zebra: 6 } as const;

const PAVEMENT_WIDTH = 2.5;
const ZEBRA_LENGTH = 3;
const PAVEMENT: Rgb = 0x9c988f;

const AREA_COLOR: Readonly<Record<AreaKind, Rgb>> = {
  [AreaKind.Park]: 0x6f8a4c,
  [AreaKind.Grass]: 0x7a9152,
  [AreaKind.Water]: 0x3f7386,
  [AreaKind.Plaza]: 0xb0a898,
  [AreaKind.Parking]: 0x5d5e60,
  [AreaKind.Sand]: 0xcdb98a,
  [AreaKind.Forest]: 0x5b7842,
  [AreaKind.Sports]: 0x5f8f6a,
};

/** Biggest first: a pond or a pitch inside a park must end up on top of it. */
export function areasInDrawOrder(areas: readonly Area[]): Area[] {
  return areas
    .map((area) => ({ area, size: Math.abs(signedArea(area.rings[0]!)) }))
    .sort((a, b) => b.size - a.size)
    .map((a) => a.area);
}

/** Lower layers first, then the less important class. */
export function roadsInDrawOrder(roads: readonly Road[]): Road[] {
  return [...roads].sort((a, b) => a.layer - b.layer || b.class - a.class);
}

export function buildGround(block: BlockData): { ground: MeshData | null; asphalt: MeshData | null } {
  const ground = new MeshWriter(false);
  for (const area of areasInDrawOrder(block.areas)) addArea(ground, area);

  const roads = roadsInDrawOrder(block.roads);
  for (const road of roads) {
    if (road.class <= RoadClass.Residential && !road.unpaved && !road.tunnel) {
      addRibbon(ground, road, road.width / 2 + PAVEMENT_WIDTH, PAVEMENT);
    }
  }
  for (const road of roads) if (isFootway(road)) addRibbon(ground, road, road.width / 2, PAVEMENT);

  const asphalt = new MeshWriter(true);
  const trims = markingTrims(block.roads);
  for (const road of roads) {
    if (!isFootway(road)) addRibbon(asphalt, road, road.width / 2, roadColor(road), markingCode(road), trims.get(road));
  }
  for (const p of block.points) if (p.kind === PointKind.Crossing) addZebra(asphalt, roads, p.x, p.z);
  return { ground: ground.finish(), asphalt: asphalt.finish() };
}

function isFootway(road: Road): boolean {
  return road.class === RoadClass.Pedestrian || road.class === RoadClass.Footway;
}

function roadColor(road: Road): Rgb {
  if (road.class === RoadClass.Rail) return 0x7d766c;
  if (road.unpaved || road.class === RoadClass.Track) return 0xa08c6b;
  return road.class <= RoadClass.Secondary ? 0x4b4d51 : 0x57585b;
}

function markingCode(road: Road): number {
  const lanes = Math.min(15, Math.max(1, road.lanes));
  if (road.class === RoadClass.Rail) return Marking.Rail * 16;
  if (road.class === RoadClass.Tram) return Marking.Tram * 16;
  if (road.unpaved || lanes < 2 || !isDrivable(road.class)) return 0;
  if (road.class <= RoadClass.Tertiary) return (road.oneway ? Marking.OneWay : Marking.TwoWay) * 16 + lanes;
  if (road.class === RoadClass.Residential && road.width >= 6 && !road.oneway) return Marking.Simple * 16 + lanes;
  return 0;
}

/**
 * How far markings stop before each end. They stop at a junction with a road of the same or higher
 * rank and run through everything else, such as a yard entrance or a mere continuation.
 */
function markingTrims(roads: readonly Road[]): Map<Road, readonly [number, number]> {
  const arms = new Map<number, { road: Road; dx: number; dz: number }[]>();
  const direction = (road: Road, atStart: boolean): { dx: number; dz: number } => {
    const p = road.points, n = p.length;
    const [ax, az, bx, bz] = atStart ? [p[0]!, p[1]!, p[2]!, p[3]!] : [p[n - 2]!, p[n - 1]!, p[n - 4]!, p[n - 3]!];
    const length = Math.hypot(bx - ax, bz - az) || 1;
    return { dx: (bx - ax) / length, dz: (bz - az) / length };
  };
  for (const road of roads) {
    if (!isDrivable(road.class)) continue;
    for (const atStart of [true, false]) {
      const node = atStart ? road.startNode : road.endNode;
      if (node === NO_NODE) continue;
      const list = arms.get(node) ?? [];
      list.push({ road, ...direction(road, atStart) });
      arms.set(node, list);
    }
  }
  const trimAt = (road: Road, atStart: boolean): number => {
    const own = direction(road, atStart);
    let trim = 0;
    for (const arm of arms.get(atStart ? road.startNode : road.endNode) ?? []) {
      const straight = arm.dx * own.dx + arm.dz * own.dz < -0.87;
      if (arm.road === road || arm.road.class > road.class || straight) continue;
      trim = Math.max(trim, arm.road.width / 2 + 1.5);
    }
    return trim;
  };
  return new Map(roads.map((r) => [r, [trimAt(r, true), trimAt(r, false)]]));
}

function addArea(out: MeshWriter, area: Area): void {
  const { points, triangles } = triangulate(area.rings);
  // Alpha 0 tells the ground shader to reflect the sky.
  const alpha = area.kind === AreaKind.Water ? 0 : 255;
  const color = AREA_COLOR[area.kind] ?? AREA_COLOR[AreaKind.Grass];
  const first = out.vertexCount;
  for (let i = 0; i < points.length; i += 2) out.vertex(points[i]!, 0, points[i + 1]!, 0, 1, 0, color, undefined, alpha);
  for (let i = 0; i < triangles.length; i += 3) {
    out.triangle(first + triangles[i]!, first + triangles[i + 1]!, first + triangles[i + 2]!);
  }
}

function onBorder(x: number, z: number): boolean {
  return x <= 0 || z <= 0 || x >= BLOCK_SIZE || z >= BLOCK_SIZE;
}

/**
 * A road surface with round ends. Ends on the block border stay straight. Gentle bends are mitred. In a
 * bend too tight for that the inner edge would run backwards, so there each segment is a plain rectangle
 * and a disc under them fills the gap.
 */
function addRibbon(
  out: MeshWriter, road: Road, half: number, color: Rgb, code = 0, trims: readonly [number, number] = [0, 0],
): void {
  const line = withoutRepeats(road.points);
  if (line.length < 4) return;
  for (const end of [0, line.length - 2]) {
    if (!onBorder(line[end]!, line[end + 1]!)) addDisc(out, line[end]!, line[end + 1]!, half, color);
  }

  const { points, along, total } = splitAt(line, trims);
  const n = points.length / 2;
  const marked = (from: number): boolean => from >= trims[0] - 1e-6 && from < total - trims[1] - 1e-6;
  const normals = Array.from({ length: n - 1 }, (_, i): Offset => {
    const length = along[i + 1]! - along[i]!;
    return [
      (-(points[i * 2 + 3]! - points[i * 2 + 1]!) / length) * half,
      ((points[i * 2 + 2]! - points[i * 2]!) / length) * half,
    ];
  });
  const joints = Array.from({ length: n }, (_, i): Offset | null => {
    if (i === 0) return normals[0]!;
    if (i === n - 1) return normals[n - 2]!;
    // Each bend may use half of a segment, so the two ends of one never cross.
    const room = Math.min(along[i]! - along[i - 1]!, along[i + 1]! - along[i]!) / 2;
    return miter(normals[i - 1]!, normals[i]!, half, room);
  });
  joints.forEach((joint, i) => {
    if (!joint) addDisc(out, points[i * 2]!, points[i * 2 + 1]!, half, color);
  });
  // Each segment has its own vertices, because the marking code changes between segments.
  for (let i = 0; i + 1 < n; i++) {
    const c = marked(along[i]!) ? code : 0;
    const at = (k: number, side: 1 | -1): number => {
      const [ox, oz] = joints[k] ?? normals[i]!;
      return out.vertex(points[k * 2]! + ox * side, 0, points[k * 2 + 1]! + oz * side, 0, 1, 0, color, [
        half * side, along[k]!, half, c,
      ]);
    };
    // Offsets point to the right of the direction of travel.
    out.quad(at(i, 1), at(i + 1, 1), at(i + 1, -1), at(i, -1));
  }
}

function withoutRepeats(points: FlatPoints): number[] {
  const out = [points[0]!, points[1]!];
  for (let i = 2; i < points.length; i += 2) {
    if (Math.hypot(points[i]! - out.at(-2)!, points[i + 1]! - out.at(-1)!) > 0.05) out.push(points[i]!, points[i + 1]!);
  }
  return out;
}

/** Inserts points where markings start and stop. */
function splitAt(line: readonly number[], trims: readonly [number, number]) {
  let total = 0;
  for (let i = 2; i < line.length; i += 2) total += Math.hypot(line[i]! - line[i - 2]!, line[i + 1]! - line[i - 1]!);
  const cuts = [trims[0], total - trims[1]].filter((c) => c > 0.01 && c < total - 0.01).sort((a, b) => a - b);
  const points = [line[0]!, line[1]!];
  const along = [0];
  let walked = 0;
  for (let i = 2; i < line.length; i += 2) {
    const ax = line[i - 2]!, az = line[i - 1]!, bx = line[i]!, bz = line[i + 1]!;
    const length = Math.hypot(bx - ax, bz - az);
    for (const cut of cuts) {
      if (cut <= walked + 0.01 || cut >= walked + length - 0.01) continue;
      const t = (cut - walked) / length;
      points.push(ax + (bx - ax) * t, az + (bz - az) * t);
      along.push(cut);
    }
    walked += length;
    points.push(bx, bz);
    along.push(walked);
  }
  return { points, along, total };
}

type Offset = readonly [x: number, z: number];

/** Right edge where two segments meet, or null when it would move more than `room` along them. */
function miter(a: Offset, b: Offset, half: number, room: number): Offset | null {
  const mx = a[0] + b[0], mz = a[1] + b[1];
  const lengthSq = mx * mx + mz * mz;
  // Also covers a turn right back, where the edges never meet.
  if (lengthSq < half * half) return null;
  const scale = (2 * half * half) / lengthSq;
  const joint: Offset = [mx * scale, mz * scale];
  return Math.hypot(joint[0] - a[0], joint[1] - a[1]) > room ? null : joint;
}

function addDisc(out: MeshWriter, x: number, z: number, radius: number, color: Rgb): void {
  const segments = radius > 4 ? 16 : 10;
  const center = out.vertex(x, 0, z, 0, 1, 0, color);
  const rim = Array.from({ length: segments }, (_, i) => {
    const turn = (i / segments) * Math.PI * 2;
    return out.vertex(x + Math.sin(turn) * radius, 0, z + Math.cos(turn) * radius, 0, 1, 0, color);
  });
  for (let i = 0; i < segments; i++) out.triangle(center, rim[i]!, rim[(i + 1) % segments]!);
}

function addZebra(out: MeshWriter, roads: readonly Road[], x: number, z: number): void {
  let best = 3;
  let found: { road: Road; x: number; z: number; dx: number; dz: number } | null = null;
  for (const road of roads) {
    if (road.class > RoadClass.Living) continue;
    const p = road.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i]!, az = p[i + 1]!, bx = p[i + 2]!, bz = p[i + 3]!;
      const { distance, t } = distanceToSegment(x, z, ax, az, bx, bz);
      const length = Math.hypot(bx - ax, bz - az);
      if (distance >= best || length < 0.05) continue;
      best = distance;
      found = { road, x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / length, dz: (bz - az) / length };
    }
  }
  if (!found) return;
  const { road, dx, dz } = found;
  const half = road.width / 2;
  const at = (side: number, forward: number): number =>
    out.vertex(
      found.x - dz * side * half + dx * forward, 0, found.z + dx * side * half + dz * forward,
      0, 1, 0, roadColor(road), [side * half, forward, half, Marking.Zebra * 16],
    );
  const l = ZEBRA_LENGTH / 2;
  out.quad(at(1, -l), at(1, l), at(-1, l), at(-1, -l));
}
