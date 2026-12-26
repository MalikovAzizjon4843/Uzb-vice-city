import type { Area, BlockData, Road } from '../../contracts/block';
import { AreaKind, NO_NODE, PointKind, RoadClass, isDrivable } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { signedArea } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import type { PaintedLine } from './markings';
import { Marking, planMarkings } from './markings';
import type { Rgb } from './meshWriter';
import { MeshWriter } from './meshWriter';
import type { MeshData } from './payload';
import type { MedianStrip } from './medians';
import { distanceToSegment, hash01, simplifyRing, triangulate } from './polygon';

/**
 * Everything flat lies exactly at y = 0 and is drawn in index order without depth (see materials.ts),
 * so what is added later covers what was added before, or shines through where the shader makes it thin.
 */

/** From the kerb to the outer edge of the pavement. */
export const PAVEMENT_WIDTH = 2.6;
/** The kerb stone, seen from above. */
export const KERB_WIDTH = 0.18;
/** The ditch behind the pavement, from the kerb. The strip of ground beyond it ends at `VERGE_WIDTH`. */
export const DITCH = { from: 2.75, to: 3.4 } as const;
export const VERGE_WIDTH = 5.6;
const ZEBRA_LENGTH = 3;
/** Grass spreads this far over its edge, and gets thinner. */
const FRINGE = 0.9;

/**
 * What the ground shader paints (materials.ts). A vertex carries metres to the right of the middle of a strip, metres
 * along it, half the width of the carriageway in it, and this. Areas use the first number for the way across their
 * fringe, from 0 to 1.
 */
export const Ground = {
  Soil: 0, Grass: 1, Slabs: 2, Concrete: 3, Asphalt: 4, Court: 5, Water: 6,
  /** Strips along a road. */
  Verge: 7, VergeWithDitch: 8, Pavement: 9, Kerb: 10, Path: 11,
} as const;
export type Ground = (typeof Ground)[keyof typeof Ground];

const SLABS_COLOR: Rgb = 0xaaa297;
const KERB_COLOR: Rgb = 0xc4c0b6;
const LAWN_COLOR: Rgb = 0x687c48;

const AREA_LOOK: Readonly<Record<AreaKind, readonly [Ground, Rgb]>> = {
  [AreaKind.Park]: [Ground.Grass, 0x67794a],
  [AreaKind.Grass]: [Ground.Grass, 0x71824e],
  [AreaKind.Water]: [Ground.Water, 0x3f7386],
  [AreaKind.Plaza]: [Ground.Slabs, 0xb3aa99],
  [AreaKind.Parking]: [Ground.Asphalt, 0x646567],
  [AreaKind.Sand]: [Ground.Soil, 0xcdb98a],
  [AreaKind.Forest]: [Ground.Grass, 0x586b40],
  [AreaKind.Sports]: [Ground.Court, 0x5f8f6a],
};

/** Whether people walk beside the road on a pavement with a kerb. */
export function hasPavement(road: Road): boolean {
  return road.class <= RoadClass.Residential && !road.unpaved && !road.tunnel;
}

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

export function buildGround(block: BlockData, medians: readonly MedianStrip[]): Record<'ground' | 'asphalt' | 'markings', MeshData | null> {
  const ground = new MeshWriter(true);
  for (const area of areasInDrawOrder(block.areas)) addArea(ground, area);

  const roads = roadsInDrawOrder(block.roads);
  const paved = roads.filter(hasPavement);
  const ends = countEnds(roads);
  for (const road of paved) {
    if (road.class <= RoadClass.Trunk) continue;
    addRibbon(ground, road, road.width / 2 + VERGE_WIDTH, LAWN_COLOR, road.width / 2, hasDitch(road) ? Ground.VergeWithDitch : Ground.Verge);
  }
  // Round ends first: they only fill what no strip covers.
  for (const road of paved) addRoundEnds(ground, road, road.width / 2 + PAVEMENT_WIDTH, SLABS_COLOR, road.width / 2, Ground.Pavement);
  for (const road of paved) addRibbon(ground, road, road.width / 2 + PAVEMENT_WIDTH, SLABS_COLOR, road.width / 2, Ground.Pavement);
  for (const road of roads) {
    if (!isFootway(road)) continue;
    addRoundEnds(ground, road, road.width / 2, SLABS_COLOR, road.width / 2, Ground.Path);
    addRibbon(ground, road, road.width / 2, SLABS_COLOR, road.width / 2, Ground.Path);
  }
  for (const strip of medians) addMedian(ground, strip);
  // After all pavements, or the pavement of a side street would cover the kerb at the corner. Only carriageways do.
  for (const road of paved) {
    const half = road.width / 2 + KERB_WIDTH;
    addRoundEnds(ground, road, half, KERB_COLOR, road.width / 2, Ground.Kerb, (node) => (ends.get(node) ?? 0) <= 2);
    addRibbon(ground, road, half, KERB_COLOR, road.width / 2, Ground.Kerb);
  }

  const asphalt = new MeshWriter(true);
  const carriageways = roads.filter((r) => !isFootway(r));
  for (const road of carriageways) addRoundEnds(asphalt, road, road.width / 2, roadColor(road), road.width / 2, roadCode(road));
  for (const road of carriageways) addRibbon(asphalt, road, road.width / 2, roadColor(road), road.width / 2, roadCode(road));

  // On a layer of their own, or the round end of one road would cover the lines of the next, also across a block border.
  const markings = new MeshWriter(true);
  for (const line of planMarkings(roads, block.points)) addLine(markings, line);
  for (const p of block.points) if (p.kind === PointKind.Crossing) addZebra(markings, roads, p.x, p.z);
  return { ground: ground.finish(), asphalt: asphalt.finish(), markings: markings.finish() };
}

function countEnds(roads: readonly Road[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const { startNode, endNode } of roads) for (const n of [startNode, endNode]) out.set(n, (out.get(n) ?? 0) + 1);
  out.delete(NO_NODE);
  return out;
}

/** Older streets have one on both sides. The same answer for all pieces of a street. */
export function hasDitch(road: Road): boolean {
  if (road.class <= RoadClass.Trunk || road.class > RoadClass.Residential) return false;
  let seed = road.class;
  for (let i = 0; i < road.name.length; i++) seed = Math.imul(seed, 31) + road.name.charCodeAt(i);
  return hash01(seed, 5) < 0.7;
}

export function isFootway(road: Road): boolean {
  return road.class === RoadClass.Pedestrian || road.class === RoadClass.Footway;
}

function roadColor(road: Road): Rgb {
  if (road.class === RoadClass.Rail) return 0x7d766c;
  if (isDirt(road)) return 0xa08c6b;
  return road.class <= RoadClass.Secondary ? 0x4b4d51 : 0x57585b;
}

const isDirt = (road: Road): boolean => road.unpaved || road.class === RoadClass.Track;

/** Codes of carriageways are at least this, those of the ground are less. */
const ROAD_CODE = 1024;

/** Lanes, 16 x line style, 128 x what the road is made of, 1024 x a number of its own for patches and manholes. */
function roadCode(road: Road): number {
  const style = road.class === RoadClass.Rail ? Marking.Rail : road.class === RoadClass.Tram ? Marking.Tram : Marking.None;
  const made = road.class === RoadClass.Rail ? RoadBed.Gravel : isDirt(road) ? RoadBed.Dirt : RoadBed.Asphalt;
  const lanes = isDrivable(road.class) ? Math.min(15, Math.max(1, road.lanes)) : 0;
  return lanes + 16 * style + 128 * made + ROAD_CODE * (1 + Math.floor(hash01(Math.round(road.points[0]! * 32), Math.round(road.points[1]! * 32)) * 1000));
}
export const RoadBed = { Asphalt: 0, Dirt: 1, Gravel: 2 } as const;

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
  const [look, color] = AREA_LOOK[area.kind] ?? AREA_LOOK[AreaKind.Grass];
  const first = out.vertexCount;
  for (let i = 0; i < points.length; i += 2) out.vertex(points[i]!, 0, points[i + 1]!, 0, 1, 0, color, [0, 0, 0, look]);
  for (let i = 0; i < triangles.length; i += 3) {
    out.triangle(first + triangles[i]!, first + triangles[i + 1]!, first + triangles[i + 2]!);
  }
  if (look === Ground.Grass || look === Ground.Soil) for (const ring of area.rings) addFringe(out, ring, look, color);
}

/** A strip along the outside of a ring in which its ground thins out. None along the block border, where it goes on. */
function addFringe(out: MeshWriter, ring: FlatPoints, look: Ground, color: Rgb): void {
  const p = simplifyRing(ring, 0.15), n = p.length / 2;
  const normals = Array.from({ length: n }, (_, i): Offset => {
    const j = (i + 1) % n;
    const dx = p[j * 2]! - p[i * 2]!, dz = p[j * 2 + 1]! - p[i * 2 + 1]!, length = Math.hypot(dx, dz) || 1;
    // Inside is on the left, for holes too.
    return [-dz / length, dx / length];
  });
  const corners = normals.map((b, i): Offset => {
    const a = normals[(i + n - 1) % n]!;
    const scale = FRINGE / Math.max(0.6, 1 + a[0] * b[0] + a[1] * b[1]);
    return [(a[0] + b[0]) * scale, (a[1] + b[1]) * scale];
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2]!, az = p[i * 2 + 1]!, bx = p[j * 2]!, bz = p[j * 2 + 1]!;
    if (onBorder(ax, az) && onBorder(bx, bz) && (ax === bx || az === bz)) continue;
    const at = (x: number, z: number, across: number): number => out.vertex(x, 0, z, 0, 1, 0, color, [across, 0, 0, look]);
    let [ox, oz] = corners[i]!, [px, pz] = corners[j]!;
    // On an edge shorter than its corners reach, the strip would turn over.
    if ((bx + px - ax - ox) * (bx - ax) + (bz + pz - az - oz) * (bz - az) <= 0) {
      ox = px = normals[i]![0] * FRINGE;
      oz = pz = normals[i]![1] * FRINGE;
    }
    out.quad(at(ax + ox, az + oz, 1), at(bx + px, bz + pz, 1), at(bx, bz, 0), at(ax, az, 0));
  }
}

/** Grass from the kerb to the middle between two carriageways. */
function addMedian(out: MeshWriter, { path, half, samples }: MedianStrip): void {
  for (let i = 0; i + 1 < samples.length; i++) {
    const a = samples[i]!, b = samples[i + 1]!;
    const near = [path.at(-half, a.s), path.at(-half, b.s)] as const;
    // The other half covers the overlap, or this one does. Both are the same grass.
    const far = [path.at(-half - a.gap / 2 - 0.3, a.s), path.at(-half - b.gap / 2 - 0.3, b.s)] as const;
    // Inside of a sharp bend the far edge runs backwards.
    if ((far[1].x - far[0].x) * (near[1].x - near[0].x) + (far[1].z - far[0].z) * (near[1].z - near[0].z) <= 0) continue;
    const at = ({ x, z }: { x: number; z: number }): number => out.vertex(x, 0, z, 0, 1, 0, LAWN_COLOR, [0, 0, 0, Ground.Grass]);
    out.quad(at(near[0]), at(near[1]), at(far[1]), at(far[0]));
  }
}

function onBorder(x: number, z: number): boolean {
  return x <= 0 || z <= 0 || x >= BLOCK_SIZE || z >= BLOCK_SIZE;
}

/**
 * A strip along a road. Gentle bends are mitred. In a bend too tight for that the inner edge would run backwards, so
 * there each segment is a plain rectangle and a disc under them fills the gap. `inner` is half the carriageway.
 */
function addRibbon(out: MeshWriter, road: Road, half: number, color: Rgb, inner: number, code: number): void {
  const points = withoutRepeats(road.points);
  if (points.length < 4) return;
  closeBorderSeam(points);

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
    if (!joint) addDisc(out, points[i * 2]!, points[i * 2 + 1]!, half, color, inner, code);
  });
  // Each segment has its own vertices, because the ends of two plain rectangles differ.
  for (let i = 0; i + 1 < n; i++) {
    const at = (k: number, side: 1 | -1): number => {
      const [ox, oz] = joints[k] ?? normals[i]!;
      return out.vertex(points[k * 2]! + ox * side, 0, points[k * 2 + 1]! + oz * side, 0, 1, 0, color, [
        half * side, along[k]!, inner, code,
      ]);
    };
    // Offsets point to the right of the direction of travel.
    out.quad(at(i, 1), at(i + 1, 1), at(i + 1, -1), at(i, -1));
  }
}

/** Ends on the block border stay straight. */
function addRoundEnds(
  out: MeshWriter, road: Road, half: number, color: Rgb, inner: number, code: number, wanted: (node: number) => boolean = () => true,
): void {
  const points = withoutRepeats(road.points);
  if (points.length < 4) return;
  for (const [end, node] of [[0, road.startNode], [points.length - 2, road.endNode]] as const) {
    if (!onBorder(points[end]!, points[end + 1]!) && wanted(node)) addDisc(out, points[end]!, points[end + 1]!, half, color, inner, code);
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

/** Its first number is the distance from the middle, so that edges look the same as along the road. */
function addDisc(out: MeshWriter, x: number, z: number, radius: number, color: Rgb, inner: number, code: number): void {
  const segments = radius > 4 ? 16 : radius > 1.6 ? 10 : 8;
  // No lanes: tracks of tyres must not turn into rings.
  const plain = code >= ROAD_CODE ? code - (code % 16) : code;
  const center = out.vertex(x, 0, z, 0, 1, 0, color, [0, 0, inner, plain]);
  const rim = Array.from({ length: segments }, (_, i) => {
    const turn = (i / segments) * Math.PI * 2;
    return out.vertex(x + Math.sin(turn) * radius, 0, z + Math.cos(turn) * radius, 0, 1, 0, color, [radius, 0, inner, plain]);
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
