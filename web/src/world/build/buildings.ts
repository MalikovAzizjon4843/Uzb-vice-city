import type { Building } from '../../contracts/block';
import { RoofShape } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { signedArea } from '../../contracts/geo';
import { LEVEL_HEIGHT } from '../../contracts/units';
import type { Look } from './facades';
import { lookCode, planWall, wallCode } from './facades';
import type { MeshWriter, Rgb } from './meshWriter';
import type { TrimeshData } from './payload';
import { centroid, distanceToSegment, isConvex, simplifyRing, triangulate } from './polygon';

const PARAPET = 0.7;
/** Buildings that nobody misses from a few hundred metres. */
const FAR_MIN_AREA = 35;
const FAR_MIN_HEIGHT = 5;
const FAR_TOLERANCE = 1.2;
/** Higher bottoms leave room for a car. */
const COLLIDER_MAX_BOTTOM = 3;

const TILE: readonly Rgb[] = [0x8a5a44, 0x9b6a4f, 0x6d6f73, 0x5e7466, 0x7d6656];
const FLAT_ROOF: readonly Rgb[] = [0x8b8a86, 0x7c7d7e, 0x9a958c, 0x86807a];
const DOME: Rgb = 0x2f9c9c;

const pick = (list: readonly Rgb[], seed: number): Rgb => list[seed % list.length]!;

/** A roof that is not flat. `eaves` is where the walls end. */
type Roof =
  | { readonly shape: 'flat'; readonly eaves: number }
  | { readonly shape: 'gabled' | 'hipped' | 'pyramid'; readonly eaves: number; readonly ring: FlatPoints }
  | { readonly shape: 'dome'; readonly eaves: number; readonly x: number; readonly z: number; readonly radius: number };

/** Falls back to a flat roof for outlines that the simple shapes do not fit. */
export function planRoof(b: Building): Roof {
  const flat: Roof = { shape: 'flat', eaves: b.height };
  const rise = (b.height - b.minHeight) * 0.45;
  if (b.roof === RoofShape.Flat || b.rings.length > 1) return flat;

  if (b.roof === RoofShape.Dome) {
    const outer = b.rings[0]!;
    const { x, z } = centroid(outer);
    let radius = rise;
    for (let i = 0; i < outer.length; i += 2) {
      const j = (i + 2) % outer.length;
      const d = distanceToSegment(x, z, outer[i]!, outer[i + 1]!, outer[j]!, outer[j + 1]!).distance;
      radius = Math.min(radius, d * 0.92);
    }
    return radius < 1 ? flat : { shape: 'dome', eaves: b.height - radius, x, z, radius };
  }

  const ring = simplifyRing(b.rings[0]!, 0.3);
  if (!isConvex(ring) || ring.length > 16) return flat;
  const sides = ring.length === 8 ? sideLengths(ring) : null;
  const span = sides ? Math.min(sides[0]! + sides[2]!, sides[1]! + sides[3]!) / 2 : Math.sqrt(-signedArea(ring));
  const eaves = b.height - Math.min(rise, Math.max(0.8, span * 0.3));
  if (!sides) return { shape: 'pyramid', eaves, ring };
  return { shape: b.roof === RoofShape.Gabled ? 'gabled' : 'hipped', eaves, ring };
}

function sideLengths(ring: FlatPoints): number[] {
  const out: number[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    out.push(Math.hypot(ring[j]! - ring[i]!, ring[j + 1]! - ring[i + 1]!));
  }
  return out;
}

export function addBuildingNear(out: MeshWriter, b: Building, look: Look): void {
  const roof = planRoof(b);
  const parapet = roof.shape === 'flat' && b.height - b.minHeight > 5 ? PARAPET : 0;
  addWalls(out, b, look, b.rings, look.fronts, roof.eaves);
  if (parapet > 0) for (const ring of b.rings) addParapetInside(out, ring, b.height - parapet, b.height, look.wall);
  addRoof(out, b, look, roof, b.rings, roof.eaves - parapet, 14);
  if (b.minHeight > 0.5) addUnderside(out, b, look);
}

/** Cheaper version: straight outline, no parapet and no courtyards. Skips small buildings. */
export function addBuildingFar(out: MeshWriter, b: Building, look: Look): void {
  const outer = b.rings[0]!;
  if (-signedArea(outer) < FAR_MIN_AREA && b.height < FAR_MIN_HEIGHT) return;
  const roof = planRoof(b);
  const rings = [simplifyRing(outer, FAR_TOLERANCE)];
  addWalls(out, b, look, rings, frontsAfterSimplify(outer, rings[0]!, look.fronts), roof.eaves);
  addRoof(out, b, look, roof, rings, roof.eaves, 8);
}

/** Corners of the simple outline are corners of the full one. A side is a front when the longest wall behind it is. */
function frontsAfterSimplify(full: FlatPoints, simple: FlatPoints, fronts: readonly boolean[]): boolean[] {
  if (simple.length === full.length) return [...fronts];
  const lengths = sideLengths(full);
  const n = lengths.length;
  const find = (x: number, z: number): number => {
    for (let i = 0; i < n; i++) if (full[i * 2] === x && full[i * 2 + 1] === z) return i;
    return 0;
  };
  const corners = Array.from({ length: simple.length / 2 }, (_, i) => find(simple[i * 2]!, simple[i * 2 + 1]!));
  return corners.map((from, i) => {
    const to = corners[(i + 1) % corners.length]!;
    let longest = from;
    for (let k = from; k !== to; k = (k + 1) % n) if (lengths[k]! > lengths[longest]!) longest = k;
    return fronts[longest]!;
  });
}

function addWalls(
  out: MeshWriter, b: Building, look: Look, rings: readonly FlatPoints[], fronts: readonly boolean[], top: number,
): void {
  const levels = levelsOf(b, top);
  const grounded = isGrounded(b);
  const code = lookCode(look);
  rings.forEach((ring, r) => {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const ax = ring[i]!, az = ring[i + 1]!, bx = ring[j]!, bz = ring[j + 1]!;
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.01) continue;
      // The building is on the left of a -> b, so outside is on the right.
      const nx = -(bz - az) / length, nz = (bx - ax) / length;
      const wall = planWall(look, length, levels, r === 0 && fronts[i / 2]!, grounded);
      const u = wall.columns || length / look.bay, v = grounded ? 0 : 1;
      const at = (x: number, y: number, z: number, along: number, up: number): number =>
        out.vertex(x, y, z, nx, 0, nz, look.wall, [along, up, wallCode(wall), code]);
      out.quad(
        at(ax, b.minHeight, az, 0, v),
        at(bx, b.minHeight, bz, u, v),
        at(bx, top, bz, u, v + levels),
        at(ax, top, az, 0, v + levels),
      );
    }
  });
}

/** Floors between the bottom of a building and the end of its walls. */
export function levelsOf(b: Building, top: number): number {
  return Math.max(1, Math.round((top - b.minHeight) / LEVEL_HEIGHT));
}

export function isGrounded(b: Building): boolean {
  return b.minHeight <= 0.5;
}

function addParapetInside(out: MeshWriter, ring: FlatPoints, bottom: number, top: number, color: Rgb): void {
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const ax = ring[i]!, az = ring[i + 1]!, bx = ring[j]!, bz = ring[j + 1]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.01) continue;
    const nx = (bz - az) / length, nz = -(bx - ax) / length;
    const at = (x: number, y: number, z: number): number => out.vertex(x, y, z, nx, 0, nz, color);
    out.quad(at(bx, bottom, bz), at(ax, bottom, az), at(ax, top, az), at(bx, top, bz));
  }
}

function addRoof(
  out: MeshWriter, b: Building, look: Look, roof: Roof, rings: readonly FlatPoints[], y: number, domeSegments: number,
): void {
  if (roof.shape === 'flat' || roof.shape === 'dome') {
    const { points, triangles } = triangulate(rings);
    const color = pick(FLAT_ROOF, b.seed);
    const first = out.vertexCount;
    for (let i = 0; i < points.length; i += 2) out.vertex(points[i]!, y, points[i + 1]!, 0, 1, 0, color);
    for (let i = 0; i < triangles.length; i += 3) {
      out.triangle(first + triangles[i]!, first + triangles[i + 1]!, first + triangles[i + 2]!);
    }
    if (roof.shape === 'dome') addDome(out, roof.x, roof.eaves, roof.z, roof.radius, domeSegments);
    return;
  }

  const color = pick(TILE, b.seed);
  const n = roof.ring.length / 2;
  const corner = (i: number): number[] => [roof.ring[(i % n) * 2]!, roof.eaves, roof.ring[(i % n) * 2 + 1]!];
  if (roof.shape === 'pyramid') {
    const c = centroid(roof.ring);
    for (let i = 0; i < n; i++) out.face(corner(i), corner(i + 1), [c.x, b.height, c.z], color);
    return;
  }

  // Start at a long side, so that the ridge runs along the building.
  const sides = sideLengths(roof.ring);
  const start = sides[0]! + sides[2]! >= sides[1]! + sides[3]! ? 0 : 1;
  const p = [0, 1, 2, 3].map((i) => corner(start + i));
  const long = (sides[start]! + sides[(start + 2) % 4]!) / 2;
  const short = (sides[start + 1]! + sides[(start + 3) % 4]!) / 2;
  const inset = roof.shape === 'gabled' ? 0 : Math.min(0.49, short / 2 / long);
  const middle = (a: number[], c: number[]): number[] => [(a[0]! + c[0]!) / 2, b.height, (a[2]! + c[2]!) / 2];
  const east = middle(p[1]!, p[2]!), west = middle(p[3]!, p[0]!);
  const along = (from: number[], to: number[]): number[] => [
    from[0]! + (to[0]! - from[0]!) * inset, b.height, from[2]! + (to[2]! - from[2]!) * inset,
  ];
  const r1 = along(east, west), r2 = along(west, east);
  const ends = roof.shape === 'gabled' ? look.wall : color;
  out.face(p[0]!, p[1]!, r1, color);
  out.face(p[0]!, r1, r2, color);
  out.face(p[1]!, p[2]!, r1, ends);
  out.face(p[2]!, p[3]!, r2, color);
  out.face(p[2]!, r2, r1, color);
  out.face(p[3]!, p[0]!, r2, ends);
}

function addDome(out: MeshWriter, x: number, y: number, z: number, radius: number, segments: number): void {
  const rows = Math.ceil(segments / 3);
  const first = out.vertexCount;
  for (let row = 0; row <= rows; row++) {
    const up = (row / rows) * (Math.PI / 2);
    for (let i = 0; i <= segments; i++) {
      const turn = (i / segments) * Math.PI * 2;
      const nx = Math.cos(up) * Math.sin(turn), ny = Math.sin(up), nz = Math.cos(up) * Math.cos(turn);
      out.vertex(x + nx * radius, y + ny * radius, z + nz * radius, nx, ny, nz, DOME);
    }
  }
  const stride = segments + 1;
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < segments; i++) {
      const a = first + row * stride + i;
      out.quad(a, a + 1, a + 1 + stride, a + stride);
    }
  }
}

function addUnderside(out: MeshWriter, b: Building, look: Look): void {
  const { points, triangles } = triangulate(b.rings);
  const first = out.vertexCount;
  const color = look.wall;
  for (let i = 0; i < points.length; i += 2) out.vertex(points[i]!, b.minHeight, points[i + 1]!, 0, -1, 0, color);
  for (let i = 0; i < triangles.length; i += 3) {
    out.triangle(first + triangles[i]!, first + triangles[i + 2]!, first + triangles[i + 1]!);
  }
}

/** Walls and a flat lid. The walls start below the ground, so that nothing slips under them. */
export class ColliderWriter {
  readonly #vertices: number[] = [];
  readonly #indices: number[] = [];

  add(b: Building): void {
    if (b.minHeight > COLLIDER_MAX_BOTTOM) return;
    const top = planRoof(b).eaves;
    const bottom = b.minHeight > 0.5 ? b.minHeight : -1;
    this.addPrism(b.rings, bottom, top);
  }

  /** Walls and a lid over any outline. */
  addPrism(rings: readonly FlatPoints[], bottom: number, top: number): void {
    const { points, triangles } = triangulate(rings);
    const n = points.length / 2;
    const first = this.#vertices.length / 3;
    for (const y of [bottom, top]) {
      for (let i = 0; i < points.length; i += 2) this.#vertices.push(points[i]!, y, points[i + 1]!);
    }
    let start = first;
    for (const ring of rings) {
      const count = ring.length / 2;
      for (let i = 0; i < count; i++) {
        const a = start + i, c = start + ((i + 1) % count);
        this.#indices.push(a, c, c + n, a, c + n, a + n);
      }
      start += count;
    }
    for (const t of triangles) this.#indices.push(first + n + t);
  }

  /** A closed post on the ground. `ring` has four corners, counter-clockwise seen from above. */
  addPost(ring: FlatPoints, height: number): void {
    const first = this.#vertices.length / 3;
    for (const y of [-1, height]) for (let i = 0; i < 8; i += 2) this.#vertices.push(ring[i]!, y, ring[i + 1]!);
    for (let i = 0; i < 4; i++) {
      const a = first + i, c = first + ((i + 1) % 4);
      this.#indices.push(a, c, c + 4, a, c + 4, a + 4);
    }
    this.#indices.push(first + 4, first + 5, first + 6, first + 4, first + 6, first + 7);
  }

  finish(): TrimeshData | null {
    if (this.#indices.length === 0) return null;
    return { vertices: new Float32Array(this.#vertices), indices: new Uint32Array(this.#indices) };
  }
}
