import type { Area, BlockData, Road } from '../../contracts/block';
import { AreaKind, PointKind, RoadClass } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { signedArea } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import type { PaintedLine } from './markings';
import { Marking, planMarkings } from './markings';
import type { Rgb } from './meshWriter';
import { MeshWriter } from './meshWriter';
import type { MeshData } from './payload';
import { distanceToSegment, triangulate } from './polygon';

/**
 * Everything flat lies exactly at y = 0 and is drawn in index order without depth (see materials.ts),
 * so what is added later covers what was added before.
 */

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

export function buildGround(block: BlockData): Record<'ground' | 'asphalt' | 'markings', MeshData | null> {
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
  for (const road of roads) if (!isFootway(road)) addRibbon(asphalt, road, road.width / 2, roadColor(road), railCode(road));

  // On a layer of their own, or the round end of one road would cover the lines of the next, also across a block border.
  const markings = new MeshWriter(true);
  for (const line of planMarkings(roads, block.points)) addLine(markings, line);
  for (const p of block.points) if (p.kind === PointKind.Crossing) addZebra(markings, roads, p.x, p.z);
  return { ground: ground.finish(), asphalt: asphalt.finish(), markings: markings.finish() };
}

function isFootway(road: Road): boolean {
  return road.class === RoadClass.Pedestrian || road.class === RoadClass.Footway;
}

function roadColor(road: Road): Rgb {
  if (road.class === RoadClass.Rail) return 0x7d766c;
  if (road.unpaved || road.class === RoadClass.Track) return 0xa08c6b;
  return road.class <= RoadClass.Secondary ? 0x4b4d51 : 0x57585b;
}

function railCode(road: Road): number {
  if (road.class === RoadClass.Rail) return Marking.Rail * 16;
  return road.class === RoadClass.Tram ? Marking.Tram * 16 : 0;
}

/** Half the width of the strip that carries a line. The rest is asphalt, so that the shader can smooth the line. */
const STRIP = 0.3;
const SEAM = 0.04;

function addLine(out: MeshWriter, { road, style, points }: PaintedLine): void {
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az, from] = points[i]!, [bx, bz, to] = points[i + 1]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-3) continue;
    const ox = (-(bz - az) / length) * STRIP, oz = ((bx - ax) / length) * STRIP;
    const at = (x: number, z: number, side: 1 | -1, along: number): number =>
      out.vertex(x + ox * side, 0, z + oz * side, 0, 1, 0, roadColor(road), [STRIP * side, along, STRIP, style * 16]);
    out.quad(at(ax, az, 1, from), at(bx, bz, 1, to), at(bx, bz, -1, to), at(ax, az, -1, from));
  }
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
function addRibbon(out: MeshWriter, road: Road, half: number, color: Rgb, code = 0): void {
  const points = withoutRepeats(road.points);
  if (points.length < 4) return;
  closeBorderSeam(points);
  for (const end of [0, points.length - 2]) {
    if (!onBorder(points[end]!, points[end + 1]!)) addDisc(out, points[end]!, points[end + 1]!, half, color);
  }

  const n = points.length / 2;
  const along = [0];
  for (let i = 1; i < n; i++) {
    along.push(along[i - 1]! + Math.hypot(points[i * 2]! - points[i * 2 - 2]!, points[i * 2 + 1]! - points[i * 2 - 1]!));
  }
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
  // Each segment has its own vertices, because the ends of two plain rectangles differ.
  for (let i = 0; i + 1 < n; i++) {
    const at = (k: number, side: 1 | -1): number => {
      const [ox, oz] = joints[k] ?? normals[i]!;
      return out.vertex(points[k * 2]! + ox * side, 0, points[k * 2 + 1]! + oz * side, 0, 1, 0, color, [
        half * side, along[k]!, half, code,
      ]);
    };
    // Offsets point to the right of the direction of travel.
    out.quad(at(i, 1), at(i + 1, 1), at(i + 1, -1), at(i, -1));
  }
}

/** Lets a road end a little behind the block border. Else rounding leaves hairlines to the other half of the road. */
function closeBorderSeam(points: number[]): void {
  const extend = (end: number, from: number): void => {
    const x = points[end]!, z = points[end + 1]!;
    if (!onBorder(x, z)) return;
    const dx = x - points[from]!, dz = z - points[from + 1]!, length = Math.hypot(dx, dz);
    points[end] = x + (dx / length) * SEAM;
    points[end + 1] = z + (dz / length) * SEAM;
  };
  const last = points.length - 2;
  extend(0, 2);
  extend(last, last - 2);
}

function withoutRepeats(points: FlatPoints): number[] {
  const out = [points[0]!, points[1]!];
  for (let i = 2; i < points.length; i += 2) {
    if (Math.hypot(points[i]! - out.at(-2)!, points[i + 1]! - out.at(-1)!) > 0.05) out.push(points[i]!, points[i + 1]!);
  }
  return out;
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
