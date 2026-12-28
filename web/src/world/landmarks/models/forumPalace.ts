import { Layer } from '../layers';
import type { Arch, Face, Sculptor, Skin } from '../sculptor';
import { addSkirt, sidesOf } from './parts';

/**
 * A white palace with a portico of eight columns, round corners of dark glass and a flat dome. Outline, height and the
 * dome's place are those of the map, the front is measured on photographs. The back is a guess.
 */
const HEIGHT = 40.2;
const HALF = 41.4;
const FRONT = 2;
const BACK = 111.7;
const FLOOR = 2.2;
/** Below this are windows and columns, above it the wall under the roof. */
const TOP = 27;
const CORNER = 4.2;
/** From the end of a wall to the opening of the portico. */
const PIER = 14;
const RECESS = 4.2;
const BAYS = 7;

const WHITE: Skin = { layer: Layer.Concrete };
const TRIM: Skin = { layer: Layer.Plain, tint: 0xf6f3ea };
const GRANITE: Skin = { layer: Layer.Marble, tint: 0x55565a, glow: 0.12 };
const ROOF: Skin = { layer: Layer.Plain, tint: 0xb9b7b2, glow: 0.04 };
const RELIEF: Skin = { layer: Layer.Relief };
const GLASS: Skin = { layer: Layer.Glazing, repeat: [1, 1] };
const SHELL: Skin = { layer: Layer.Concrete, tint: 0xf2eee2, glow: 0.42, repeat: [36, 2] };

export function buildForumPalace(to: Sculptor): void {
  const body = { x0: -HALF, x1: HALF, z0: FRONT, z1: BACK };
  // Black granite below, a little wider than the walls.
  to.box(-HALF - 1.5, HALF + 1.5, FRONT - 1.5, BACK + 1.5, 0, FLOOR, { walls: GRANITE });
  to.solidBox(-HALF - 1.5, HALF + 1.5, FRONT - 1.5, BACK + 1.5, 0, FLOOR);
  to.solidBox(-HALF, HALF, FRONT + RECESS, BACK, FLOOR, HEIGHT);
  to.solidBox(-HALF - 2, HALF + 2, FRONT - 2, FRONT + RECESS, TOP, HEIGHT);
  for (const side of [-1, 1]) to.solidBox(side < 0 ? -HALF : HALF - PIER, side < 0 ? -HALF + PIER : HALF, FRONT, FRONT + RECESS, FLOOR, TOP);

  const [front, left, back, right] = sidesOf(to, body) as [Face, Face, Face, Face];
  for (const face of [front, left, back, right]) {
    face.rect(0, TOP, Infinity, 33, WHITE);
    if (!to.isFar) face.slab(0.1, TOP + 0.2, face.length - 0.1, TOP + 0.9, 0, 0.25, TRIM);
  }
  addPortico(to, front);
  if (to.isFar) for (const face of [left, back, right]) face.rect(CORNER, FLOOR, face.length - CORNER, TOP, { layer: Layer.Glazing, repeat: [12, 1] });
  else for (const face of [left, back, right]) addSide(face);
  addCorners(to);

  // The edge of the roof leans out over rows of small vaults.
  if (!to.isFar) addSkirt(to, body, 32.4, 0.05, 33, 0.7, TRIM);
  addSkirt(to, body, 33, to.isFar ? 0 : 0.7, 37.6, 2.6, { layer: Layer.Stalactite, glow: 0.5 });
  addSkirt(to, body, 37.6, 2.9, HEIGHT, 3.1, TRIM);
  if (!to.isFar) addSkirt(to, body, 37.6, 2.6, 37.6 + 1e-3, 2.9, TRIM);
  to.lid([-HALF - 3.1, FRONT - 3.1, -HALF - 3.1, BACK + 3.1, HALF + 3.1, BACK + 3.1, HALF + 3.1, FRONT - 3.1], HEIGHT, ROOF);

  const z = 48.2, r = 31.9, rows = to.isFar ? 3 : 8;
  to.turned(
    0, z,
    [
      [HEIGHT, r], [HEIGHT + 1.2, r, TRIM],
      ...Array.from({ length: rows + 1 }, (_, i) => {
        const turn = (i / rows) * (Math.PI / 2);
        return [HEIGHT + 1.2 + 8.6 * Math.sin(turn), i === rows ? 0 : r * 0.985 * Math.cos(turn), SHELL] as const;
      }),
    ],
    to.isFar ? 16 : 48,
  );
  if (!to.isFar) addStorks(to, HEIGHT + 9.6, z);
}

function addPortico(to: Sculptor, face: Face): void {
  const s0 = PIER, s1 = face.length - PIER, wide = s1 - s0;
  if (to.isFar) {
    face.rect(CORNER, FLOOR, s0, TOP, WHITE);
    face.rect(s1, FLOOR, face.length - CORNER, TOP, WHITE);
    face.rect(s0, FLOOR, s1, TOP, { layer: Layer.Glazing, repeat: [BAYS, 1] });
    return;
  }
  for (const [from, end] of [[CORNER, s0], [s1, face.length - CORNER]] as const) {
    const middle = (from + end) / 2 + (from < s0 ? -0.6 : 0.6);
    face.rect(from, FLOOR, end, TOP, WHITE);
    face.slab(middle - 2.4, FLOOR + 1.6, middle + 2.4, 21.6, 0, 0.12, TRIM);
    face.rect(middle - 1.9, FLOOR + 2.1, middle + 1.9, 21.1, RELIEF, 0.15);
    face.rect(middle - 2.4, 22.2, middle + 2.4, TOP - 0.1, { layer: Layer.Medallion, repeat: [1, 1], glow: 0.7 }, 0.08);
  }
  // Two steps around the opening.
  for (const [w, out] of [[1.5, 0.28], [0.7, 0.5]] as const) {
    face.slab(s0 - w, FLOOR, s0, TOP + w * 0.6, 0, out, TRIM);
    face.slab(s1, FLOOR, s1 + w, TOP + w * 0.6, 0, out, TRIM);
  }
  // Inside of the recess: its ends, ceiling and the wall of glass.
  const p = (s: number, y: number, o: number): [number, number, number] => face.at(s, y, o);
  to.patch([p(s0, FLOOR, 0), p(s0, FLOOR, -RECESS), p(s0, TOP, -RECESS), p(s0, TOP, 0)], WHITE);
  to.patch([p(s1, FLOOR, -RECESS), p(s1, FLOOR, 0), p(s1, TOP, 0), p(s1, TOP, -RECESS)], WHITE);
  to.patch([p(s0, TOP, -RECESS), p(s1, TOP, -RECESS), p(s1, TOP, 0), p(s0, TOP, 0)], { ...TRIM, glow: 0.7 });
  const pitch = (wide - 2.6) / BAYS, first = s0 + 1.3;
  face.rect(s0, FLOOR, s1, TOP, { ...WHITE, glow: 0.6 }, -RECESS);
  for (let i = 0; i < BAYS; i++) {
    const from = first + i * pitch;
    face.rect(from + 1.1, FLOOR, from + pitch - 1.1, TOP - 1.2, GLASS, -RECESS + 0.06);
    if (i < 2 || i > 4) continue;
    // Wooden doors with a white surround in the three bays of the middle.
    const middle = from + pitch / 2;
    const door: Arch = { middle, half: 1.25, spring: FLOOR + 3.4, top: FLOOR + 4.9 };
    face.around(from + 1.1, FLOOR, from + pitch - 1.1, FLOOR + 6.4, door, { ...TRIM, glow: 0.7 }, 8, -RECESS + 0.5);
    face.filled(door, FLOOR, { layer: Layer.Door, repeat: [1, 1], glow: 0.7 }, 8, -RECESS + 0.3);
  }
  for (let i = 0; i <= BAYS; i++) {
    const [x, , z] = face.at(first + i * pitch, 0, -1.6);
    const shaft: Skin = { layer: Layer.Plain, glow: 0.66 };
    to.turned(
      x, z,
      [
        [FLOOR, 1.25], [FLOOR + 0.5, 1.25, shaft], [FLOOR + 0.7, 0.85, shaft], [FLOOR + 2, 1.16, { ...RELIEF, glow: 0.7 }], [FLOOR + 3.4, 0.86, { ...RELIEF, glow: 0.7 }],
        [TOP - 4, 0.72, shaft], [TOP - 3.8, 0.9, shaft], [TOP - 3.4, 0.74, shaft], [TOP - 0.5, 1.4, { ...RELIEF, glow: 0.7 }], [TOP, 1.45, shaft],
      ],
      12,
    );
    to.solidPost(x, z, 1.1, TOP);
  }
}

/** Tall windows between flat pillars. */
function addSide(face: Face): void {
  const s0 = CORNER, wide = face.length - 2 * CORNER;
  const bays = Math.round(wide / 7.4), pitch = wide / bays;
  face.rect(s0, FLOOR, s0 + wide, TOP, WHITE);
  for (let i = 0; i < bays; i++) {
    const from = s0 + i * pitch;
    if (i === 0 || i === bays - 1) {
      face.rect(from + pitch / 2 - 1.9, FLOOR + 2.1, from + pitch / 2 + 1.9, 21.1, RELIEF, 0.08);
      face.rect(from + pitch / 2 - 2.4, 22.2, from + pitch / 2 + 2.4, TOP - 0.1, { layer: Layer.Medallion, repeat: [1, 1] }, 0.08);
      continue;
    }
    face.rect(from + 1.2, FLOOR, from + pitch - 1.2, TOP - 1.2, GLASS, 0.05);
    face.slab(from - 0.6, FLOOR, from + 0.6, TOP, 0, 0.55, TRIM);
  }
}

/** A quarter of a round tower of glass at each corner. */
function addCorners(to: Sculptor): void {
  const steps = to.isFar ? 2 : 6;
  const glass: Skin = { layer: Layer.Glazing, repeat: [1, 1] };
  for (const [x, z, from] of [[HALF, FRONT, 0], [-HALF, FRONT, 1], [-HALF, BACK, 2], [HALF, BACK, 3]] as const) {
    const cx = x - Math.sign(x) * CORNER, cz = z === FRONT ? z + CORNER : z - CORNER;
    // Seen from above the way goes from the right-hand end over the front to the left.
    const at = (i: number): [number, number] => {
      const turn = (from + i / steps) * (Math.PI / 2);
      return [cx + Math.cos(turn) * CORNER, cz - Math.sin(turn) * CORNER];
    };
    for (let i = 0; i < steps; i++) to.wall(...at(i), ...at(i + 1)).rect(0, FLOOR, Infinity, TOP, glass);
    if (to.isFar) continue;
    // What is above reaches over the round corner.
    const [x0, x1, z0, z1] = [Math.min(cx, x), Math.max(cx, x), Math.min(cz, z), Math.max(cz, z)];
    to.patch([[x0, TOP, z0], [x1, TOP, z0], [x1, TOP, z1], [x0, TOP, z1]], TRIM);
  }
}

/** Three birds with open wings on a ball. */
function addStorks(to: Sculptor, y: number, z: number): void {
  const metal: Skin = { layer: Layer.Plain, tint: 0xd8d2c0, glow: 0.6 };
  to.turned(0, z, [[y, 1.4], [y + 0.6, 1.2, metal], [y + 1, 0.5, metal], [y + 1.6, 1.1, metal], [y + 2.4, 0.6, metal], [y + 2.7, 0, metal]], 10);
  for (let k = 0; k < 3; k++) {
    const turn = (k / 3) * Math.PI * 2 + 0.5, c = Math.cos(turn), s = Math.sin(turn);
    /** Metres before the bird, to its side and up. */
    const p = (ahead: number, side: number, up: number): [number, number, number] => [c * (1.6 + ahead) - s * side, y + 3 + up, z + s * (1.6 + ahead) + c * side];
    const both = (corners: readonly [number, number, number][]): void => {
      to.patch(corners, metal);
      to.patch([corners[1]!, corners[0]!, corners[3]!, corners[2]!], metal);
    };
    for (const side of [-1, 1]) both([p(-0.5, 0, 0), p(0.5, 0, 0.2), p(0.2, side * 2.2, 1.7), p(-0.7, side * 2.4, 1.4)]);
    both([p(-1.6, 0, -0.5), p(1, 0, -0.1), p(1, 0, 0.3), p(-1.4, 0, 0)]);
    both([p(0.8, 0, 0), p(2.3, 0, 1.1), p(2.2, 0, 1.3), p(0.8, 0, 0.3)]);
    both([p(-0.6, 0, -3), p(-0.45, 0, -3), p(0.1, 0, 0), p(-0.2, 0, 0)]);
  }
}
