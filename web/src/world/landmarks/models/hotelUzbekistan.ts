import { Layer } from '../layers';
import type { Face, Sculptor, Skin } from '../sculptor';
import { Lamp } from '../sculptor';

/**
 * The hotel like an open book. Outline and height are those of the map: 60 m, with a staircase tower of 65 m behind and a
 * low hall of 7 m around it. Rows of sun screens are counted on photographs of the front. The back is a guess.
 */
const HEIGHT = 60;
const HALF_FRONT = 39.2;
const HALF_BACK = 42.2;

const LOBBY = 4.4;
const BASE = 8.2;
const ROWS = 14;
const SCREENS = BASE + ROWS * 3.1;
const FINS = SCREENS + 3.1;
const TOP_FLOOR = FINS + 4;

const FRAME: Skin = { layer: Layer.Concrete, tint: 0xf3efe6, glow: 0.12, lamp: Lamp.White };
const PLAIN: Skin = { layer: Layer.Concrete, tint: 0xe9e2d4, glow: 0.05, lamp: Lamp.White };
/** Lamps on the ground light the blind walls from below. */
const WASHED: Skin = { layer: Layer.Concrete, tint: 0xe9e2d4, glow: (y) => 0.04 + 0.62 * Math.exp(-y / 17), lamp: Lamp.Beams };
const STONE: Skin = { layer: Layer.Marble, tint: 0x9a6a5c, glow: 0.12 };
const ROOF: Skin = { layer: Layer.Plain, tint: 0x8f8c86, glow: 0 };
const GOLD: Skin = { layer: Layer.Plain, tint: 0xf0c04a, glow: 1 };

/** The front bends smoothly between two almost straight wings. */
export const frontAt = (x: number): number => 4 - Math.hypot(4, 0.4 * x);
const backAt = (x: number): number => 18.3 - (Math.hypot(6, 0.36 * x) - 6);

export function buildHotelUzbekistan(to: Sculptor): void {
  const pieces = to.isFar ? 4 : 18;
  const along = (half: number, i: number): number => half - (2 * half * i) / pieces;
  for (let i = 0; i < pieces; i++) {
    const [a, b] = [along(HALF_FRONT, i), along(HALF_FRONT, i + 1)];
    const front = to.wall(a, frontAt(a), b, frontAt(b));
    addStorey(front, i, to.isFar, true);
    const [c, d] = [along(HALF_BACK, i + 1), along(HALF_BACK, i)];
    addStorey(to.wall(-d, backAt(d), -c, backAt(c)), i + 50, to.isFar, false);
    to.patch(
      [[a, HEIGHT - 0.5, frontAt(a)], [b, HEIGHT - 0.5, frontAt(b)], [c, HEIGHT - 0.5, backAt(c)], [d, HEIGHT - 0.5, backAt(d)]],
      ROOF, [0, 1, 0],
    );
  }
  // Blind walls at both ends, a little before the screens, so that they frame the front.
  for (const side of [-1, 1]) {
    const [fx, fz, bx, bz] = [side * HALF_FRONT, frontAt(HALF_FRONT), side * HALF_BACK, backAt(HALF_BACK)];
    const end = side < 0 ? to.wall(fx, fz, bx, bz) : to.wall(bx, bz, fx, fz);
    // In rows, because light is given at corners.
    const rows = [0, 8, 16, 28, 44, HEIGHT];
    for (let i = 1; i < rows.length; i++) end.rect(0, rows[i - 1]!, Infinity, rows[i]!, WASHED, 0.05);
    if (to.isFar) continue;
    const near = side < 0 ? 0 : HALF_FRONT * 2;
    // Edge of the end wall, seen from the front.
    const edge = to.wall(HALF_FRONT, frontAt(HALF_FRONT), -HALF_FRONT, frontAt(HALF_FRONT));
    edge.slab(near === 0 ? edge.length - 0.5 : -0.1, 0, near === 0 ? edge.length + 0.1 : 0.5, HEIGHT + 0.5, -0.8, 0.9, FRAME);
  }

  // Stairs and lifts behind, and the low hall.
  to.box(-9.6, 9.5, 12, 24.8, 0, 65, { walls: PLAIN, lid: ROOF });
  to.solidBox(-9.6, 9.5, 12, 24.8, 0, 65);
  addHall(to);
  for (let i = 0; i < 6; i++) {
    const [a, b] = [HALF_FRONT - (i * HALF_FRONT) / 3, HALF_FRONT - ((i + 1) * HALF_FRONT) / 3];
    const wide = HALF_BACK / HALF_FRONT;
    to.solid([b, frontAt(b), b * wide, backAt(b * wide), a * wide, backAt(a * wide), a, frontAt(a)], 0, HEIGHT);
  }
  if (to.isFar) return;
  addCanopy(to);
  addName(to, 'HOTEL UZBEKISTAN', 3.4);
}

/** One piece of the front or the back from the ground to the roof. `piece` numbers its rooms. */
function addStorey(face: Face, piece: number, isFar: boolean, isFront: boolean): void {
  const w = face.length;
  const rooms = Math.max(1, Math.round(w / 4.8)), bays = rooms * 2, from = piece * bays;
  face.rect(0, 0, w, LOBBY, { layer: Layer.Lobby, repeat: [rooms, 1], from });
  face.rect(0, LOBBY, w, BASE, { layer: Layer.Fins, repeat: [bays * 2, 1], from: from * 2, glow: 0.35 });
  face.rect(0, BASE, w, SCREENS, { layer: Layer.Screen, repeat: [bays, ROWS], from, glow: 0.12 });
  face.rect(0, SCREENS, w, FINS, { layer: Layer.Fins, repeat: [bays * 2, 1], from: from * 2, glow: 0.12 });
  face.rect(0, FINS, w, TOP_FLOOR, { layer: Layer.TopFloor, repeat: [rooms, 1], from, glow: 0.12 });
  if (isFar) {
    face.rect(0, TOP_FLOOR, w, HEIGHT, FRAME);
    return;
  }
  // Thin slabs that throw a shadow: below the first screens, above the last ones, and the edge of the roof.
  face.slab(0, LOBBY - 0.25, w, LOBBY + 0.15, 0, 0.7, FRAME);
  face.slab(0, SCREENS - 0.12, w, SCREENS + 0.12, 0, 0.35, FRAME);
  face.slab(0, FINS - 0.15, w, FINS + 0.15, 0, 0.45, FRAME);
  face.slab(0, TOP_FLOOR, w, HEIGHT, -0.6, isFront ? 0.75 : 0.4, FRAME);
}

/** Around the yard side, from the outline of the map. */
function addHall(to: Sculptor): void {
  const ring = [-10.9, 24.8, -11.2, 76.8, 16.7, 77.6, 45.1, 68, 54.2, 95.3, 68.2, 90.5, 54.3, 48.8, 39.9, 6] as const;
  const skin: Skin = { layer: Layer.Lobby, glow: 0.1 };
  const n = ring.length / 2;
  for (let i = 0; i + 1 < n; i++) {
    const face = to.wall(ring[i * 2]!, ring[i * 2 + 1]!, ring[i * 2 + 2]!, ring[i * 2 + 3]!);
    face.rect(0, 0, Infinity, 4.6, skin);
    face.rect(0, 4.6, Infinity, 7, FRAME);
  }
  // Its roof in three convex pieces.
  for (const piece of [
    [-10.9, 13, -11.2, 76.8, 16.7, 77.6, 45.1, 68, 39.9, 6], [39.9, 6, 45.1, 68, 54.3, 48.8], [54.3, 48.8, 45.1, 68, 54.2, 95.3, 68.2, 90.5],
  ]) {
    to.lid(piece, 7, ROOF);
    to.solid(piece, 0, 7);
  }
}

/** The arched roof over the drive in front of the door. */
function addCanopy(to: Sculptor): void {
  const half = 7.6, front = -11, back = 0.2, steps = 12;
  const rise = (x: number): number => 5.1 + 1.5 * Math.cos((x / half) * (Math.PI / 2));
  for (let i = 0; i < steps; i++) {
    const a = half - (2 * half * i) / steps, b = half - (2 * half * (i + 1)) / steps;
    to.patch([[a, 4.6, front], [b, 4.6, front], [b, rise(b), front], [a, rise(a), front]], { ...FRAME, glow: 0.45 });
    to.patch([[a, rise(a), front], [b, rise(b), front], [b, rise(b), back], [a, rise(a), back]], FRAME);
    to.patch([[b, 4.6, front], [a, 4.6, front], [a, 4.6, back], [b, 4.6, back]], { ...FRAME, glow: 0.8 });
  }
  for (const side of [-1, 1]) {
    const x = side * half;
    const wall = side < 0 ? to.wall(x, front, x, back) : to.wall(x, back, x, front);
    wall.rect(0, 4.6, Infinity, rise(x), FRAME);
    for (const z of [front + 0.6, -4.6]) {
      const px = side * (half - 0.8);
      to.box(px - 0.45, px + 0.45, z - 0.45, z + 0.45, 0, 4.6, { walls: { ...FRAME, glow: 0.5 } });
      to.box(px - 0.6, px + 0.6, z - 0.6, z + 0.6, 0, 0.9, { walls: STONE });
      to.solidBox(px - 0.6, px + 0.6, z - 0.6, z + 0.6, 0, 4.6);
    }
  }
  to.solidBox(-half, half, front, back, 4.6, 6.4);
}

/** Strokes of the letters on a grid 2 wide and 4 high: x0, y0, x1, y1. */
const LETTERS: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  H: [[0, 0, 0, 4], [2, 0, 2, 4], [0, 2, 2, 2]],
  O: [[0, 0.7, 0, 3.3], [2, 0.7, 2, 3.3], [0.6, 0, 1.4, 0], [0.6, 4, 1.4, 4], [0, 3.3, 0.6, 4], [1.4, 4, 2, 3.3], [2, 0.7, 1.4, 0], [0.6, 0, 0, 0.7]],
  T: [[0, 4, 2, 4], [1, 0, 1, 4]],
  E: [[0, 0, 0, 4], [0, 0, 2, 0], [0, 2, 1.7, 2], [0, 4, 2, 4]],
  L: [[0, 0, 0, 4], [0, 0, 2, 0]],
  U: [[0, 0.7, 0, 4], [2, 0.7, 2, 4], [0.6, 0, 1.4, 0], [0.6, 0, 0, 0.7], [2, 0.7, 1.4, 0]],
  Z: [[0, 4, 2, 4], [0, 0, 2, 0], [0, 0, 2, 4]],
  B: [[0, 0, 0, 4], [0, 0, 1.5, 0], [0, 2.1, 1.5, 2.1], [0, 4, 1.4, 4], [1.5, 0, 2, 0.6], [2, 0.6, 2, 1.5], [2, 1.5, 1.5, 2.1], [1.4, 4, 1.9, 3.5], [1.9, 3.5, 1.9, 2.6], [1.9, 2.6, 1.5, 2.1]],
  K: [[0, 0, 0, 4], [0, 1.6, 2, 4], [0.7, 2.4, 2, 0]],
  I: [[1, 0, 1, 4]],
  S: [[0.1, 0.5, 0.6, 0], [0.6, 0, 1.5, 0], [1.5, 0, 2, 0.6], [2, 0.6, 2, 1.4], [2, 1.4, 0, 2.7], [0, 2.7, 0, 3.4], [0, 3.4, 0.6, 4], [0.6, 4, 1.4, 4], [1.4, 4, 1.9, 3.5]],
  A: [[0, 0, 1, 4], [1, 4, 2, 0], [0.4, 1.4, 1.6, 1.4]],
  N: [[0, 0, 0, 4], [0, 4, 2, 0], [2, 0, 2, 4]],
};

/** Golden letters on the edge of the roof, following its bend. */
function addName(to: Sculptor, name: string, tall: number): void {
  const unit = tall / 4, pitch = tall * 0.78, thick = 0.36, deep = 0.35;
  const start = (name.length * pitch) / 2;
  [...name].forEach((letter, i) => {
    const middle = start - (i + 0.5) * pitch;
    const a = middle + unit, b = middle - unit;
    const face = to.wall(a, frontAt(a) - 0.3, b, frontAt(b) - 0.3);
    const y0 = HEIGHT + 0.5;
    for (const [x0, h0, x1, h1] of LETTERS[letter] ?? []) {
      const [s0, t0, s1, t1] = [x0 * unit, y0 + h0 * unit, x1 * unit, y0 + h1 * unit];
      const length = Math.hypot(s1 - s0, t1 - t0) || 1;
      const ds = ((s1 - s0) / length) * thick, dt = ((t1 - t0) / length) * thick;
      // The four corners of the stroke, counter-clockwise from the front, with ends that reach over the corner.
      const c = [[s0 - ds + dt, t0 - dt - ds], [s1 + ds + dt, t1 + dt - ds], [s1 + ds - dt, t1 + dt + ds], [s0 - ds - dt, t0 - dt + ds]] as const;
      to.patch(c.map(([s, y]) => face.at(s, y, deep)), GOLD);
      to.patch([c[1], c[0], c[3], c[2]].map(([s, y]) => face.at(s, y, 0)), { ...GOLD, glow: 0.25 });
      c.forEach(([s, y], k) => {
        const [r, h] = c[(k + 1) % 4]!;
        to.patch([face.at(s, y, 0), face.at(r, h, 0), face.at(r, h, deep), face.at(s, y, deep)], { ...GOLD, tint: 0xb88a2c, glow: 0.3 });
      });
    }
  });
}
