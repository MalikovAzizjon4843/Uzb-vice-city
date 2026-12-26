import type { Building } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { isGrounded, levelsOf, planRoof } from './buildings';
import type { Look } from './facades';
import { ACCENTS, DESIGNS, Tile, lookCode, planWall, tileAt, wallCode } from './facades';
import type { MeshWriter, Rgb } from './meshWriter';
import { simplifyRing } from './polygon';

/**
 * What stands out of a wall: cornices, balconies, canopies, awnings and porticos. Drawn only close to the player.
 * Everything else on a wall is painted.
 */

const BALCONY_DEPTH = 1.1;
const CANOPY = { height: 2.6, depth: 1.4, thickness: 0.18 } as const;
const PORTICO = { depth: 2.3, radius: 0.24, sides: 7 } as const;
const AWNING_DEPTH = 1.1;
/** More on one building would cost more than anybody sees. */
const MAX_BALCONIES = 48;

const BALCONIES: readonly Tile[] = [Tile.PanelBalcony, Tile.PanelLoggia, Tile.BrickBalcony];
const DOORS: readonly Tile[] = [Tile.PanelDoor, Tile.BrickDoor, Tile.ScreenDoor, Tile.CivicDoor];

export interface Surroundings {
  /** False where another building stands. */
  isOpen(x: number, z: number): boolean;
  /** False on a carriageway, too. */
  isFree(x: number, z: number): boolean;
  /** Called for each column that a car can hit: four corners, counter-clockwise seen from above. */
  post(ring: FlatPoints, height: number): void;
}

/** Places things on a wall: `s` metres along it from the left, `d` metres out of it. */
class WallFrame {
  readonly length: number;
  readonly #out: MeshWriter;
  readonly #ax: number;
  readonly #az: number;
  readonly #tx: number;
  readonly #tz: number;

  constructor(out: MeshWriter, ax: number, az: number, bx: number, bz: number) {
    this.#out = out;
    this.#ax = ax;
    this.#az = az;
    this.length = Math.hypot(bx - ax, bz - az);
    this.#tx = (bx - ax) / this.length;
    this.#tz = (bz - az) / this.length;
  }

  at(s: number, d: number): { x: number; z: number } {
    return { x: this.#ax + this.#tx * s - this.#tz * d, z: this.#az + this.#tz * s + this.#tx * d };
  }

  /** Corners [s, y, d] counter-clockwise from the front. The normal is given the same way. */
  quad(
    corners: readonly (readonly [number, number, number])[], normal: readonly [number, number, number], color: Rgb,
    detail?: (i: number) => readonly [number, number, number, number],
  ): void {
    const nx = this.#tx * normal[0] - this.#tz * normal[2], nz = this.#tz * normal[0] + this.#tx * normal[2];
    const [a, b, c, d] = corners.map(([s, y, depth], i) => {
      const { x, z } = this.at(s, depth);
      return this.#out.vertex(x, y, z, nx, normal[1], nz, color, detail?.(i));
    });
    this.#out.quad(a!, b!, c!, d!);
  }

  /** The sides, the bottom and, if wanted, the front and the top of a box that touches the wall. */
  box(s0: number, s1: number, y0: number, y1: number, depth: number, color: Rgb, { front = true, top = true } = {}): void {
    if (front) this.quad([[s0, y0, depth], [s1, y0, depth], [s1, y1, depth], [s0, y1, depth]], [0, 0, 1], color);
    this.quad([[s0, y0, 0], [s0, y0, depth], [s0, y1, depth], [s0, y1, 0]], [-1, 0, 0], color);
    this.quad([[s1, y0, depth], [s1, y0, 0], [s1, y1, 0], [s1, y1, depth]], [1, 0, 0], color);
    this.quad([[s0, y0, 0], [s1, y0, 0], [s1, y0, depth], [s0, y0, depth]], [0, -1, 0], color);
    if (top) this.quad([[s0, y1, depth], [s1, y1, depth], [s1, y1, 0], [s0, y1, 0]], [0, 1, 0], color);
  }

  column(s: number, d: number, radius: number, height: number, color: Rgb, sides: number): void {
    const first: number[] = [];
    for (let i = 0; i <= sides; i++) {
      const turn = (i / sides) * Math.PI * 2;
      const ds = Math.sin(turn), dd = Math.cos(turn);
      const { x, z } = this.at(s + ds * radius, d + dd * radius);
      const nx = this.#tx * ds - this.#tz * dd, nz = this.#tz * ds + this.#tx * dd;
      first.push(this.#out.vertex(x, 0, z, nx, 0, nz, color), this.#out.vertex(x, height, z, nx, 0, nz, color));
    }
    for (let i = 0; i < sides; i++) this.#out.quad(first[i * 2]!, first[i * 2 + 2]!, first[i * 2 + 3]!, first[i * 2 + 1]!);
  }
}

export function addBuildingTrim(out: MeshWriter, b: Building, look: Look, around: Surroundings): void {
  const roof = planRoof(b);
  const levels = levelsOf(b, roof.eaves);
  const { cornice } = DESIGNS[look.design];
  if (cornice > 0 && roof.shape === 'flat' && levels > 1) addCornice(out, b.rings[0]!, b.height, cornice, lighter(look.wall));
  if (!isGrounded(b)) return;

  const ring = b.rings[0]!;
  const code = lookCode(look);
  const floorHeight = roof.eaves / levels;
  let balconies = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const frame = new WallFrame(out, ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!);
    if (frame.length < 0.01) continue;
    const wall = planWall(look, frame.length, levels, look.fronts[i / 2]!, true);
    const bay = frame.length / wall.columns;
    for (let column = 0; column < wall.columns; column++) {
      const from = column * bay, middle = from + bay / 2;
      const ahead = frame.at(middle, 1.5);
      if (!around.isOpen(ahead.x, ahead.z)) continue;

      const ground = tileAt(wall, column, 0);
      if (ground === Tile.CivicDoor && column === Math.floor(wall.columns / 2)) {
        addPortico(frame, middle, bay, floorHeight, look, around);
      } else if (DOORS.includes(ground)) addCanopy(frame, middle, bay, look);
      else if ((ground === Tile.ShopWide || ground === Tile.ShopSplit) && (column + look.seed) % 3 !== 0) {
        addAwning(frame, from, bay, floorHeight, ACCENTS[look.accent]!);
      }

      for (let floor = 1; floor < levels && balconies < MAX_BALCONIES; floor++) {
        const tile = tileAt(wall, column, floor);
        if (!BALCONIES.includes(tile)) continue;
        balconies++;
        // The painted balcony, moved forward. Above an open one stays the wall behind it.
        const share = tile === Tile.PanelLoggia ? 0.95 : 0.375;
        const s0 = from + bay * 0.03, s1 = from + bay * 0.97, y0 = floor * floorHeight, y1 = y0 + share * floorHeight;
        frame.quad(
          [[s0, y0, BALCONY_DEPTH], [s1, y0, BALCONY_DEPTH], [s1, y1, BALCONY_DEPTH], [s0, y1, BALCONY_DEPTH]], [0, 0, 1], look.wall,
          (k) => [column + (k === 1 || k === 2 ? 0.97 : 0.03), floor + (k > 1 ? share : 0.001), wallCode(wall), code],
        );
        frame.box(s0, s1, y0, y1, BALCONY_DEPTH, tile === Tile.PanelLoggia ? look.wall : ACCENTS[look.accent]!, { front: false, top: false });
      }
    }
  }
}

function addCanopy(frame: WallFrame, middle: number, bay: number, look: Look): void {
  const half = Math.min(bay * 0.42, frame.length / 2);
  frame.box(middle - half, middle + half, CANOPY.height, CANOPY.height + CANOPY.thickness, CANOPY.depth, lighter(look.wall));
}

/** Columns with a beam in front of the main entrance, or only a canopy where there is no room for them. */
function addPortico(frame: WallFrame, middle: number, bay: number, floorHeight: number, look: Look, around: Surroundings): void {
  const half = bay * 1.3, { depth, radius, sides } = PORTICO;
  const places = [-1, -0.36, 0.36, 1].map((k) => middle + k * (half - radius * 1.6));
  const line = depth - radius * 1.6;
  const fits = middle - half > 0 && middle + half < frame.length && places.every((s) => {
    const p = frame.at(s, line + 1), q = frame.at(s, line);
    return around.isFree(p.x, p.z) && around.isFree(q.x, q.z);
  });
  if (!fits) return addCanopy(frame, middle, bay, look);

  const color = lighter(look.wall);
  const top = floorHeight * 1.12;
  frame.box(middle - half, middle + half, top - 0.5, top, depth, color);
  for (const s of places) {
    frame.column(s, line, radius, top - 0.5, color, sides);
    const corners = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([ds, dd]) => frame.at(s + ds! * radius, line + dd! * radius));
    around.post(corners.flatMap(({ x, z }) => [x, z]), top);
  }
}

function addAwning(frame: WallFrame, from: number, bay: number, floorHeight: number, color: Rgb): void {
  const s0 = from + bay * 0.04, s1 = from + bay * 0.96, high = floorHeight * 0.77, low = floorHeight * 0.66, rim = low - 0.18;
  const d = AWNING_DEPTH, slope = Math.hypot(d, high - low);
  const ny = d / slope, nd = (high - low) / slope;
  frame.quad([[s0, low, d], [s1, low, d], [s1, high, 0], [s0, high, 0]], [0, ny, nd], color);
  frame.quad([[s0, high, 0], [s1, high, 0], [s1, low, d], [s0, low, d]], [0, -ny, -nd], color);
  frame.quad([[s0, rim, d], [s1, rim, d], [s1, low, d], [s0, low, d]], [0, 0, 1], color);
}

/** A ledge around the roof, with mitred corners. */
function addCornice(out: MeshWriter, outline: FlatPoints, top: number, depth: number, color: Rgb): void {
  const ring = simplifyRing(outline, 0.15);
  const n = ring.length / 2;
  const normals = Array.from({ length: n }, (_, i) => {
    const j = (i + 1) % n;
    const dx = ring[j * 2]! - ring[i * 2]!, dz = ring[j * 2 + 1]! - ring[i * 2 + 1]!;
    const length = Math.hypot(dx, dz) || 1;
    return { x: -dz / length, z: dx / length };
  });
  const outer = normals.map((next, i) => {
    const last = normals[(i + n - 1) % n]!;
    // Sharp corners are cut short instead of growing a spike.
    const reach = depth / Math.max(0.5, 1 + last.x * next.x + last.z * next.z);
    return { x: ring[i * 2]! + (last.x + next.x) * reach, z: ring[i * 2 + 1]! + (last.z + next.z) * reach };
  });
  const bottom = top - 0.25 - depth * 0.5;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = outer[i]!, b = outer[j]!, nx = normals[i]!.x, nz = normals[i]!.z;
    // In a sharp inner corner the ledge would turn inside out.
    if ((b.x - a.x) * (ring[j * 2]! - ring[i * 2]!) + (b.z - a.z) * (ring[j * 2 + 1]! - ring[i * 2 + 1]!) <= 0) continue;
    const at = (x: number, y: number, z: number, u: readonly [number, number, number]): number => out.vertex(x, y, z, ...u, color);
    const front = [nx, 0, nz] as const, up = [0, 1, 0] as const, down = [0, -1, 0] as const;
    out.quad(at(a.x, bottom, a.z, front), at(b.x, bottom, b.z, front), at(b.x, top, b.z, front), at(a.x, top, a.z, front));
    const ax = ring[i * 2]!, az = ring[i * 2 + 1]!, bx = ring[j * 2]!, bz = ring[j * 2 + 1]!;
    out.quad(at(a.x, top, a.z, up), at(b.x, top, b.z, up), at(bx, top, bz, up), at(ax, top, az, up));
    out.quad(at(ax, bottom, az, down), at(bx, bottom, bz, down), at(b.x, bottom, b.z, down), at(a.x, bottom, a.z, down));
  }
}

function lighter(color: Rgb): Rgb {
  const part = (shift: number): number => Math.min(255, ((color >> shift) & 255) + 10) << shift;
  return part(16) | part(8) | part(0);
}
