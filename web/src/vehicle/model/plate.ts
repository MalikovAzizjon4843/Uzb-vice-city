/**
 * Number plates. 00 is not the code of any region, so no real car can have one of these numbers: 00, a letter, three
 * digits, two letters. No three.js here.
 */

export const PLATE = { width: 0.5, height: 0.115 };
/** The signs stand in cells of this width, the first one begins at `first`. Metres. */
export const SIGNS = { count: 8, first: 0.0253, cell: 0.05625, height: 0.068, stroke: 0.009 };
/** Share of the width of a cell that its sign takes. */
export const SIGN_WIDTH = 0.62;

export const PLAYER_PLATE = '00A077UZ';

type Stroke = readonly [x0: number, y0: number, x1: number, y1: number];

/** Strokes of the signs, in a box of 1 x 2. The order counts: the shader of the traffic finds them by their place. */
export const GLYPHS: Readonly<Record<string, readonly Stroke[]>> = {
  0: [[0, 0, 1, 0], [1, 0, 1, 2], [1, 2, 0, 2], [0, 2, 0, 0]],
  1: [[0.6, 0, 0.6, 2], [0.2, 1.6, 0.6, 2]],
  2: [[0, 2, 1, 2], [1, 2, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0]],
  3: [[0, 2, 1, 2], [1, 2, 1, 0], [0.2, 1, 1, 1], [1, 0, 0, 0]],
  4: [[0, 2, 0, 0.9], [0, 0.9, 1, 0.9], [1, 2, 1, 0]],
  5: [[1, 2, 0, 2], [0, 2, 0, 1.1], [0, 1.1, 1, 1.1], [1, 1.1, 1, 0], [1, 0, 0, 0]],
  6: [[1, 2, 0, 2], [0, 2, 0, 0], [0, 0, 1, 0], [1, 0, 1, 1.1], [1, 1.1, 0, 1.1]],
  7: [[0, 2, 1, 2], [1, 2, 0.4, 0]],
  8: [[0, 0, 1, 0], [1, 0, 1, 2], [1, 2, 0, 2], [0, 2, 0, 0], [0, 1, 1, 1]],
  9: [[0, 0, 1, 0], [1, 0, 1, 2], [1, 2, 0, 2], [0, 2, 0, 0.9], [0, 0.9, 1, 0.9]],
  A: [[0, 0, 0.5, 2], [0.5, 2, 1, 0], [0.2, 0.7, 0.8, 0.7]],
  B: [[0, 0, 0, 2], [0, 2, 0.75, 2], [0.75, 2, 0.75, 1.1], [0, 1.1, 1, 1.1], [1, 1.1, 1, 0], [1, 0, 0, 0]],
  C: [[1, 2, 0, 2], [0, 2, 0, 0], [0, 0, 1, 0]],
  D: [[0, 0, 0, 2], [0, 2, 0.6, 2], [0.6, 2, 1, 1.5], [1, 1.5, 1, 0.5], [1, 0.5, 0.6, 0], [0.6, 0, 0, 0]],
  E: [[1, 2, 0, 2], [0, 2, 0, 0], [0, 0, 1, 0], [0, 1.05, 0.8, 1.05]],
  F: [[1, 2, 0, 2], [0, 2, 0, 0], [0, 1.05, 0.8, 1.05]],
  G: [[1, 2, 0, 2], [0, 2, 0, 0], [0, 0, 1, 0], [1, 0, 1, 1], [1, 1, 0.5, 1]],
  H: [[0, 0, 0, 2], [1, 0, 1, 2], [0, 1, 1, 1]],
  J: [[1, 2, 1, 0], [1, 0, 0, 0], [0, 0, 0, 0.6]],
  K: [[0, 0, 0, 2], [1, 2, 0, 0.9], [0.3, 1.2, 1, 0]],
  L: [[0, 2, 0, 0], [0, 0, 1, 0]],
  M: [[0, 0, 0, 2], [0, 2, 0.5, 1], [0.5, 1, 1, 2], [1, 2, 1, 0]],
  N: [[0, 0, 0, 2], [0, 2, 1, 0], [1, 0, 1, 2]],
  O: [[0.3, 0, 0.7, 0], [0.7, 0, 1, 0.4], [1, 0.4, 1, 1.6], [1, 1.6, 0.7, 2], [0.7, 2, 0.3, 2], [0.3, 2, 0, 1.6], [0, 1.6, 0, 0.4], [0, 0.4, 0.3, 0]],
  P: [[0, 0, 0, 2], [0, 2, 1, 2], [1, 2, 1, 1], [1, 1, 0, 1]],
  Q: [[0.3, 0, 0.7, 0], [0.7, 0, 1, 0.4], [1, 0.4, 1, 1.6], [1, 1.6, 0.7, 2], [0.7, 2, 0.3, 2], [0.3, 2, 0, 1.6], [0, 1.6, 0, 0.4], [0, 0.4, 0.3, 0], [0.6, 0.5, 1, 0]],
  R: [[0, 0, 0, 2], [0, 2, 1, 2], [1, 2, 1, 1], [1, 1, 0, 1], [0.4, 1, 1, 0]],
  S: [[1, 1.7, 0.8, 2], [0.8, 2, 0, 2], [0, 2, 0, 1.1], [0, 1.1, 1, 0.9], [1, 0.9, 1, 0], [1, 0, 0.2, 0], [0.2, 0, 0, 0.3]],
  T: [[0, 2, 1, 2], [0.5, 2, 0.5, 0]],
  U: [[0, 2, 0, 0], [0, 0, 1, 0], [1, 0, 1, 2]],
  V: [[0, 2, 0.5, 0], [0.5, 0, 1, 2]],
  X: [[0, 0, 1, 2], [0, 2, 1, 0]],
  Y: [[0, 2, 0.5, 1], [1, 2, 0.5, 1], [0.5, 1, 0.5, 0]],
  Z: [[0, 2, 1, 2], [1, 2, 0, 0], [0, 0, 1, 0]],
};

export const LETTERS = 'ABCDEFGHJKLMNOPQRSTUVXYZ';
/** How many numbers there are. Small enough to be exact in a float of the shader. */
export const PLATES = LETTERS.length ** 3 * 1000;
/** Shares no factor with PLATES, so numbers come back only after all others. */
const STRIDE = 8_675_309;

/** The number of the n-th car of a game. No two of them are the same. */
export function plateOf(seed: number, n: number): number {
  return ((seed % PLATES) + (n % PLATES) * STRIDE) % PLATES;
}

export function plateText(plate: number): string {
  const L = LETTERS.length;
  const letter = (n: number): string => LETTERS[n % L]!;
  const digits = String(Math.floor(plate / L ** 2) % 1000).padStart(3, '0');
  return `00${letter(Math.floor(plate / (L ** 2 * 1000)))}${digits}${letter(Math.floor(plate / L))}${letter(plate)}`;
}
