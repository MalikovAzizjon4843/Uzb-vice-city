import { LAYER_COUNT, Layer } from './layers';

/**
 * The texture of all famous buildings, painted by code. Each layer is one tile that repeats in both directions.
 * RGB is the colour in sRGB. Alpha is what is not wall: glass, or the open part of a sun screen.
 */
export const TILE = 256;

type Color = readonly [number, number, number];
/** 0 to 1 across the tile, y up. The painter keeps the colour so far in `r`, `g`, `b` and `a`. */
type Paint = (p: Painter, x: number, y: number) => void;

const hex = (v: number): Color => [(v >> 16) & 255, (v >> 8) & 255, v & 255];
const BUFF = hex(0xcda98a), MORTAR = hex(0xb99a7e);
const NAVY = hex(0x1d2f7a), BLUE = hex(0x2b53a8), TURQUOISE = hex(0x27a3ad), PALE = hex(0xf0ead8), GOLD = hex(0xdba63c), GREEN = hex(0x3f8f62);
const DOME = hex(0x1fb0bd), DOME_DARK = hex(0x127b8c), WOOD = hex(0x6b4428), DARK = hex(0x2a221c);

/** Strokes of glazed bricks on plain ones, from the top down. */
const GREAT_LETTERS = [
  '................................................',
  '..##......##..##.............##..##.....##......',
  '..##......##..##..########...##..##.....##..##..',
  '..##..##..##..##..##....##...##..##.....##..##..',
  '..##..##..##..##..##.........##..##.....##......',
  '..##......##..##..##..####...##..##..#####..##..',
  '..##......##..##..##....##...##..##..##.##..##..',
  '..##..######..##..##....##...##..##..##.##..##..',
  '..##..##..##..##..########...##..##..#####..##..',
  '..##..##..##..##........##...##..##.....##..##..',
  '..##..######..############...##..#########..##..',
  '..##......................................##....',
  '..##########..##..##...###########..##....##....',
  '................................................',
] as const;

const PIXEL = 1 / TILE;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const fract = (v: number): number => v - Math.floor(v);
const wrap = (v: number): number => v - Math.round(v);
/** Random but always the same, and periodic, so that tiles have no seams. */
function grain(x: number, y: number, period: number): number {
  const a = ((x % period) + period) % period, b = ((y % period) + period) % period;
  return fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
}

class Painter {
  r = 0;
  g = 0;
  b = 0;
  a = 0;

  fill([r, g, b]: Color): void {
    this.r = r;
    this.g = g;
    this.b = b;
  }

  /** `share` of the colour goes over what is there. */
  over(c: Color, share: number): void {
    if (share <= 0) return;
    this.r += (c[0] - this.r) * share;
    this.g += (c[1] - this.g) * share;
    this.b += (c[2] - this.b) * share;
  }

  /** Paints where `d`, a distance in tiles, is below 0. */
  inside(c: Color, d: number, soft = PIXEL): void {
    this.over(c, clamp01(0.5 - d / soft));
  }

  line(c: Color, d: number, half: number): void {
    this.inside(c, Math.abs(d) - half);
  }

  shade(by: number): void {
    this.r *= by;
    this.g *= by;
    this.b *= by;
  }
}

const box = (x: number, y: number, w: number, h: number): number => Math.max(Math.abs(x) - w, Math.abs(y) - h);
/** An eight-pointed star of two squares. */
const star = (x: number, y: number, r: number): number => {
  const a = Math.abs(x), b = Math.abs(y);
  return Math.min(Math.max(a, b), (a + b) * Math.SQRT1_2) - r;
};
/** A flower with round petals. */
const flower = (x: number, y: number, r: number, petals: number): number =>
  Math.hypot(x, y) - r * (0.72 + 0.28 * Math.cos(Math.atan2(y, x) * petals));
/** A pointed arch standing at y = 0. */
const arch = (x: number, y: number, half: number, top: number): number => {
  const s = Math.abs(x) / half;
  const curve = top * (0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - s ** 1.5)));
  return s > 1 ? (s - 1) * half : Math.max(-y, y - curve);
};

function brick(p: Painter, x: number, y: number): void {
  const row = Math.floor(y * 24), column = x * 8 + (row % 2) / 2;
  p.fill(BUFF);
  p.shade(0.9 + 0.2 * grain(Math.floor(column), row, 24 * 8));
  const joint = Math.min(fract(y * 24) / 24, fract(column) / 8);
  p.over(MORTAR, joint < 0.006 ? 0.55 : 0);
}

/** Square glazed bricks on a grid. `pick` says which colour a cell has. */
function bricks(p: Painter, x: number, y: number, n: number, pick: (i: number, j: number) => Color | null): void {
  const i = Math.floor(x * n), j = Math.floor(y * n);
  const color = pick(i, j);
  p.fill(color ?? BUFF);
  p.shade((color ? 0.92 : 0.9) + 0.18 * grain(i, j, n));
  const edge = Math.min(fract(x * n), fract(y * n));
  if (edge < 0.12) p.shade(0.86);
}

function writing(p: Painter, x: number, y: number): void {
  p.fill(NAVY);
  p.shade(0.92 + 0.12 * grain(Math.floor(x * 32), Math.floor(y * 12), 32));
  // A thin vine behind.
  p.line(TURQUOISE, y - 0.5 - 0.2 * Math.sin(x * Math.PI * 6), 0.012);
  for (let k = 0; k < 12; k++) {
    const at = (k + 0.5 + 0.35 * (grain(k, 1, 12) - 0.5)) / 12;
    const tall = 0.45 + 0.35 * grain(k, 2, 12);
    const dx = wrap(x - at - 0.02 * Math.sin(y * 5));
    if (grain(k, 3, 12) > 0.25) p.inside(PALE, box(dx, y - 0.2 - tall / 2, 0.0085, tall / 2));
    // Bowls that hang from the line.
    const bowl = Math.hypot(dx * 3.2, y - 0.34) - 0.11;
    if (y < 0.4) p.line(PALE, bowl, 0.024);
    if (grain(k, 4, 12) > 0.6) p.inside(PALE, Math.hypot(dx * 3 + 0.08, y - 0.72) - 0.035);
  }
  p.line(PALE, y - 0.24 - 0.03 * Math.sin(x * Math.PI * 10), 0.02);
  p.inside(TURQUOISE, Math.min(y, 1 - y) - 0.04);
  p.line(PALE, Math.min(y, 1 - y) - 0.06, 0.012);
}

function vines(p: Painter, x: number, y: number): void {
  p.fill(NAVY);
  p.shade(0.95 + 0.1 * grain(Math.floor(x * 24), Math.floor(y * 24), 24));
  const wave = (u: number, v: number): number => wrap(v - 0.14 * Math.sin(u * Math.PI * 2));
  p.line(TURQUOISE, wave(x, y - 0.25), 0.012);
  p.line(TURQUOISE, wave(x + 0.5, y - 0.75), 0.012);
  p.line(GREEN, wave(y, x - 0.25), 0.009);
  p.line(GREEN, wave(y + 0.5, x - 0.75), 0.009);
  for (const [cx, cy, r, petals, color] of [
    [0, 0, 0.12, 8, PALE], [0.5, 0.5, 0.13, 8, GOLD], [0.5, 0, 0.085, 5, TURQUOISE], [0, 0.5, 0.085, 5, PALE],
    [0.25, 0.25, 0.06, 6, PALE], [0.75, 0.75, 0.06, 6, PALE], [0.25, 0.75, 0.06, 6, GOLD], [0.75, 0.25, 0.06, 6, GOLD],
  ] as const) {
    const dx = wrap(x - cx), dy = wrap(y - cy);
    p.inside(NAVY, flower(dx, dy, r * 1.2, petals));
    p.inside(color, flower(dx, dy, r, petals));
    p.inside(BLUE, Math.hypot(dx, dy) - r * 0.36);
    p.inside(PALE, Math.hypot(dx, dy) - r * 0.16);
  }
}

function stars(p: Painter, x: number, y: number): void {
  brick(p, x, y);
  const dx = x - 0.5, dy = y - 0.5, cx = wrap(x), cy = wrap(y);
  const middle = star(dx, dy, 0.25), corner = star(cx, cy, 0.17);
  // Straps that join the stars.
  for (const d of [Math.abs(dx) - 0.25, Math.abs(dy) - 0.25, (Math.abs(dx) + Math.abs(dy)) * Math.SQRT1_2 - 0.43]) {
    p.line(BLUE, d, 0.02);
    p.line(PALE, d, 0.008);
  }
  for (const [d, dist, r] of [[middle, Math.hypot(dx, dy), 0.25], [corner, Math.hypot(cx, cy), 0.17]] as const) {
    p.inside(PALE, d);
    p.inside(NAVY, d + 0.022);
    const angle = r === 0.25 ? Math.atan2(dy, dx) : Math.atan2(cy, cx);
    p.inside(TURQUOISE, dist - r * (0.62 + 0.14 * Math.cos(angle * 8)));
    p.inside(GOLD, dist - r * (0.36 + 0.08 * Math.cos(angle * 8)));
    p.inside(NAVY, dist - r * 0.13);
  }
}

function room(p: Painter, x: number, y: number): void {
  // A loggia: beige side walls, a window with a door, and the slab of the next floor.
  p.fill(hex(0xb79c78));
  p.shade(0.62 + 0.25 * y);
  const left = box(x - 0.27, y - 0.46, 0.17, 0.36), right = box(x - 0.72, y - 0.4, 0.2, 0.3);
  for (const d of [left, right]) {
    p.inside(hex(0xd9cfbd), d - 0.012);
    p.inside(hex(0x1c2630), d);
    if (d < 0) p.a = 1;
  }
  for (const s of [0.27, 0.72]) if (Math.abs(x - s) < 0.007 && y < 0.8 && y > 0.1) {
    p.fill(hex(0xd9cfbd));
    p.a = 0;
  }
  p.inside(hex(0x8b7355), box(x - 0.995, y - 0.5, 0.02, 0.5));
  p.inside(hex(0x8b7355), box(x - 0.005, y - 0.5, 0.02, 0.5));
  // An air conditioner here and there would repeat too much, so all rooms have the same small one.
  p.inside(hex(0xd8d6d0), box(x - 0.5, y - 0.72, 0.035, 0.06));
  p.inside(hex(0x9c9488), y - 0.07);
}

const PAINTS: Readonly<Record<Layer, Paint>> = {
  [Layer.Plain]: (p, x, y) => {
    p.fill([244, 244, 244]);
    p.shade(0.95 + 0.07 * grain(Math.floor(x * 64), Math.floor(y * 64), 64));
  },
  [Layer.Brick]: brick,
  [Layer.Diamonds]: (p, x, y) =>
    bricks(p, x, y, 32, (i, j) => {
      const a = (((i + j) % 16) + 16) % 16, b = (((i - j) % 16) + 16) % 16;
      if (a === 0 || b === 0) return NAVY;
      if (a === 1 || a === 15 || b === 1 || b === 15) return (a + b) % 2 === 0 ? PALE : null;
      const d = Math.max(Math.abs(a - 8), Math.abs(b - 8));
      return d <= 1 ? NAVY : d === 3 ? TURQUOISE : null;
    }),
  [Layer.Shaft]: (p, x, y) =>
    bricks(p, x, y, 32, (i, j) => {
      const m = Math.abs((i % 32) - 15.5) + Math.abs((j % 32) - 15.5);
      const ring = Math.floor(m < 16 ? m : 32 - m);
      if (ring >= 15) return BLUE;
      if (ring === 13) return PALE;
      if (ring === 8) return m < 16 ? TURQUOISE : BLUE;
      return ring <= 2 ? NAVY : null;
    }),
  [Layer.Star]: stars,
  [Layer.Arabesque]: vines,
  [Layer.Writing]: writing,
  [Layer.Border]: (p, x, y) => {
    p.fill(BLUE);
    const dx = x - 0.5, dy = y - 0.5;
    p.inside(PALE, Math.abs(dx) + Math.abs(dy) - 0.4);
    p.inside(NAVY, Math.abs(dx) + Math.abs(dy) - 0.34);
    p.inside(GOLD, flower(dx, dy, 0.2, 8));
    p.inside(NAVY, Math.hypot(dx, dy) - 0.06);
    p.inside(TURQUOISE, flower(wrap(x), dy, 0.13, 4));
    p.over(BUFF, Math.min(y, 1 - y) < 0.09 ? 1 : 0);
  },
  [Layer.Marble]: (p, x, y) => {
    p.fill(hex(0xd9d5cc));
    const i = Math.floor(x * 2), j = Math.floor(y * 2);
    p.shade(0.9 + 0.12 * grain(i, j, 2) + 0.05 * Math.sin((x * 3 + y * 2 + 0.3 * Math.sin(y * 12.566)) * Math.PI * 2));
    p.line(hex(0x9b968a), Math.min(fract(x * 2), fract(y * 2)) / 2, 0.006);
  },
  [Layer.Muqarnas]: (p, x, y) => {
    // Rows of small vaults, each row moved by half a vault.
    const row = Math.floor(y * 4), s = fract(x * 4 + (row % 2) / 2) - 0.5, t = fract(y * 4);
    p.fill(BUFF);
    const d = arch(s, t, 0.42, 0.9) / 4;
    p.inside(PALE, d - 0.008);
    p.inside(row % 2 ? BLUE : TURQUOISE, d);
    p.inside(hex(0xe6cfa6), arch(s, t, 0.27, 0.62) / 4);
    if (d < 0) p.shade(0.62 + 0.45 * (1 - t));
    p.inside(NAVY, Math.hypot(s, t - 0.3) / 4 - 0.02);
  },
  [Layer.Rib]: (p, x, y) => {
    // The groove between two ribs lies at the edge of the tile.
    p.fill(DOME);
    p.shade(0.86 + 0.2 * grain(Math.floor(x * 6), Math.floor(y * 40), 40));
    const s = Math.abs(x - 0.5) * 2;
    if (Math.floor(y * 40) % 5 === 0) p.over(PALE, 0.35);
    p.over(NAVY, 0.65 * clamp01((s - 0.72) * 5));
    p.shade(1.12 - 0.62 * s ** 2.5);
  },
  [Layer.DomeTiles]: (p, x, y) => {
    const i = Math.floor(x * 16), j = Math.floor(y * 16);
    p.fill(DOME);
    p.shade(0.93 + 0.14 * grain(i, j, 16));
    p.over(DOME_DARK, Math.min(fract(x * 16), fract(y * 16)) < 0.1 ? 0.4 : 0);
  },
  [Layer.Drum]: (p, x, y) =>
    bricks(p, x, y, 20, (i, j) => {
      // Angular strokes like square letters.
      const u = i % 10, v = j % 10;
      if (v === 0) return TURQUOISE;
      const up = u === 1 || u === 6, hook = (v === 7 && u >= 1 && u <= 4) || (v === 3 && u >= 6 && u <= 9) || (u === 4 && v >= 4 && v <= 7);
      return up && v >= 2 && v <= 8 ? NAVY : hook ? BLUE : null;
    }),
  [Layer.GreatLetters]: (p, x, y) => {
    const rows = GREAT_LETTERS.length, columns = GREAT_LETTERS[0].length;
    const i = Math.floor(x * columns), j = Math.floor((1 - y) * rows);
    const isInk = (a: number, b: number): boolean => GREAT_LETTERS[b]?.[(a + columns) % columns] === '#';
    p.fill(BUFF);
    p.shade(0.92 + 0.14 * grain(Math.floor(x * columns), Math.floor(y * rows * 2), columns));
    // A thin turquoise line follows the lower right side of each stroke.
    if (isInk(i, j)) p.over(NAVY, 1);
    else if (isInk(i - 1, j) && fract(x * columns) < 0.45) p.over(TURQUOISE, 1);
    else if (isInk(i, j - 1) && fract((1 - y) * rows) < 0.3) p.over(TURQUOISE, 1);
    p.over(MORTAR, Math.min(fract(x * columns), 1 - fract(x * columns)) < 0.05 ? 0.35 : 0);
  },
  [Layer.Lattice]: (p, x, y) => {
    p.fill(DARK);
    const dx = wrap(x * 4), dy = wrap(y * 6);
    p.line(PALE, (Math.abs(dx) + Math.abs(dy) - 0.5) / 5, 0.012);
    p.line(PALE, star(dx, dy, 0.2) / 5, 0.007);
    p.inside(PALE, Math.min(x, 1 - x, y, 1 - y) - 0.045);
  },
  [Layer.Door]: (p, x, y) => {
    p.fill(WOOD);
    p.shade(0.85 + 0.2 * grain(Math.floor(x * 48), 0, 48));
    for (const cy of [0.18, 0.5, 0.82]) {
      const d = box(Math.abs(x - 0.5) - 0.25, y - cy, 0.17, 0.12);
      p.line(hex(0x3d2413), d, 0.012);
      p.inside(hex(0x8a5b34), flower(Math.abs(x - 0.5) - 0.25, y - cy, 0.09, 6));
    }
    p.line(DARK, x - 0.5, 0.01);
    p.inside(hex(0x3d2413), Math.min(x, 1 - x, 1 - y) - 0.03);
  },
  [Layer.CatAndSun]: catAndSun,
  [Layer.Panel]: (p, x, y) => {
    brick(p, x, y * 2);
    const dx = x - 0.5, dy = (y - 0.5) * 1.9;
    p.line(NAVY, box(dx, dy, 0.45, 0.9), 0.02);
    p.line(PALE, box(dx, dy, 0.415, 0.865), 0.009);
    const body = Math.max(Math.abs(dx) * 1.25 + Math.abs(dy) * 0.52 - 0.42, Math.abs(dx) - 0.33);
    p.inside(NAVY, body - 0.02);
    p.inside(BLUE, body);
    const ring = star(dx, dy, 0.18);
    p.inside(PALE, ring - 0.015);
    p.inside(TURQUOISE, ring);
    p.inside(GOLD, flower(dx, dy, 0.12, 8));
    for (const s of [-1, 1]) {
      p.inside(PALE, flower(dx, dy - s * 0.42, 0.09, 6));
      p.inside(GOLD, Math.hypot(dx, dy - s * 0.42) - 0.03);
      p.inside(TURQUOISE, flower(Math.abs(dx) - 0.33, dy - s * 0.72, 0.09, 4));
    }
  },
  [Layer.Screen]: (p, x, y) => {
    // Two frames for each window, one high and one low. Where they overlap there is a small square.
    p.fill([244, 236, 220]);
    const high = box(wrap(x - 0.3), y - 0.72, 0.3, 0.3), low = box(wrap(x - 0.8), y - 0.27, 0.3, 0.28);
    const bar = Math.min(Math.abs(high), Math.abs(low)) - 0.045;
    p.a = clamp01(0.5 + bar / PIXEL / 1.5);
    p.shade(0.9 + 0.12 * y);
  },
  [Layer.Room]: room,
  [Layer.Fins]: (p, x, y) => {
    p.fill([244, 236, 220]);
    const bar = Math.min(Math.abs(wrap(x)) - 0.13, Math.min(y, 1 - y) - 0.035);
    p.a = clamp01(0.5 + bar / PIXEL / 1.5);
  },
  [Layer.FinsRoom]: room,
  [Layer.TopFloor]: (p, x, y) => {
    p.fill(hex(0xd29a90));
    p.shade(0.94 + 0.1 * grain(Math.floor(x * 32), Math.floor(y * 32), 32));
    if (y > 0.36) {
      p.fill(hex(0x24405e));
      p.a = 1;
    }
    const bars = [Math.abs(x - 0.36) - 0.012, Math.abs(x - 0.64) - 0.012, Math.abs(y - 0.37) - 0.02, Math.abs(y - 0.97) - 0.03, Math.abs(wrap(x)) - 0.05];
    if (x > 0.36 && x < 0.64) bars.push(Math.abs(y - 0.66) - 0.012);
    const d = Math.min(...bars);
    p.inside([240, 236, 228], d);
    p.a *= clamp01(0.5 + d / PIXEL);
  },
  [Layer.Lobby]: (p, x, y) => {
    p.fill(hex(0x27323a));
    p.a = 1;
    const column = Math.abs(wrap(x)) - 0.09;
    const bars = Math.min(Math.abs(x - 0.36) - 0.008, Math.abs(x - 0.64) - 0.008, Math.abs(y - 0.68) - 0.012, 0.05 - y > 0 ? -1 : 1);
    p.inside(hex(0xb9a98f), bars);
    p.inside(hex(0x6b3a34), Math.min(column, 0.93 - y));
    p.a *= clamp01(0.5 + Math.min(bars, column, 0.93 - y) / PIXEL);
  },
  [Layer.Concrete]: (p, x, y) => {
    p.fill([246, 244, 240]);
    p.shade(0.95 + 0.05 * grain(Math.floor(x * 32), Math.floor(y * 32), 32));
    p.line([200, 194, 184], Math.min(fract(x * 2) / 2, fract(y * 4 / 3.2) / 2), 0.004);
  },
  [Layer.Glazing]: (p, x, y) => {
    p.fill(hex(0x20262c));
    p.a = 1;
    const dx = Math.abs(x - 0.5);
    // Mullions of the glass wall, then the pointed line and the frame. The tile is four times as high as wide.
    const bars = Math.min(Math.abs(wrap(x * 3)) / 3 - 0.006, Math.abs(wrap(y * 11)) / 11 - 0.0018);
    p.inside(hex(0x3a424a), bars);
    const line = Math.abs(arch(x - 0.5, y, 0.37, 0.95)) - 0.011;
    const frame = Math.max(dx - 0.46, y - 0.985) > 0 ? -1 : 1;
    p.inside([240, 238, 232], Math.min(line, frame));
    p.a *= clamp01(0.5 + Math.min(line, frame, bars) / PIXEL);
  },
  [Layer.Relief]: (p, x, y) => {
    p.fill([240, 238, 232]);
    const dx = wrap(x * 2), dy = wrap(y * 2), cx = wrap(x * 2 + 0.5), cy = wrap(y * 2 + 0.5);
    const d = Math.min(Math.abs(star(dx, dy, 0.3)), Math.abs(star(cx, cy, 0.3)), Math.abs(Math.abs(dx) - Math.abs(dy)) * 0.7);
    // Grooves lie in the shade, their lower edges catch the light.
    p.over([186, 180, 170], clamp01(1 - d / 0.055));
    p.inside([252, 250, 246], Math.hypot(dx, dy) - 0.09, 0.02);
  },
  [Layer.Stalactite]: (p, x, y) => {
    const row = Math.floor(y * 3), t = fract(y * 3), s = fract(x + (row % 2) / 2) - 0.5;
    p.fill([238, 235, 228]);
    p.shade(0.86 + 0.14 * t);
    const d = arch(s, t, 0.4, 0.86);
    p.inside([206, 200, 190], d);
    if (d < 0) p.shade(0.72 + 0.32 * (1 - t) + 0.12 * s);
    p.inside([250, 248, 242], Math.abs(d + 0.03) - 0.02);
    p.over([170, 164, 154], t < 0.05 ? 0.7 : 0);
  },
  [Layer.Medallion]: (p, x, y) => {
    p.fill([240, 238, 232]);
    const dy = y - 0.3, dx = x - 0.5, far = Math.hypot(dx, dy), turn = Math.atan2(dy, dx);
    p.line([190, 184, 174], box(dx, y - 0.5, 0.46, 0.46), 0.012);
    if (dy > 0) {
      p.inside(GOLD, Math.abs(far - 0.36) - 0.07);
      if (Math.abs(far - 0.36) < 0.06) p.shade(0.85 + 0.3 * Math.abs(fract((turn / Math.PI) * 12) - 0.5) * 2);
      p.inside(hex(0xf6e2a0), Math.abs(far - 0.27) - 0.012);
      p.inside([206, 200, 190], flower(dx, dy - 0.1, 0.13, 8));
    }
    p.inside(GOLD, box(dx, dy + 0.03, 0.43, 0.014));
  },
  [Layer.Girih]: (p, x, y) => {
    p.fill(hex(0x24324a));
    p.a = 0.8;
    const dx = x - 0.5, dy = (y - 0.5) * 1.3, far = Math.hypot(dx, dy);
    const sx = wrap(x * 2), sy = wrap(y * 3);
    let d = Math.min(Math.abs(star(sx, sy, 0.27)), Math.abs(Math.abs(sx) - Math.abs(sy)) * 0.7) / 2.4;
    if (far < 0.24) d = Math.min(Math.abs(far - 0.215), Math.abs(flower(dx, dy, 0.13, 5)));
    const line = Math.min(d - 0.013, Math.min(x, 1 - x, y, 1 - y) - 0.02);
    p.inside([238, 236, 230], line);
    p.a *= clamp01(0.5 + line / PIXEL);
  },
  [Layer.Zigzag]: (p, x, y) =>
    bricks(p, x, y, 32, (i, j) => {
      const at = (i + Math.abs((j % 16) - 8)) % 16;
      return at === 0 ? NAVY : at === 8 ? TURQUOISE : null;
    }),
  [Layer.PlainRib]: (p, x, y) => {
    p.fill(hex(0x3aa58c));
    p.shade(0.96 + 0.06 * grain(Math.floor(x * 8), Math.floor(y * 24), 24));
    rib(p, x);
  },
  [Layer.FlowerRib]: (p, x, y) => {
    p.fill(DOME);
    p.shade(0.84 + 0.22 * grain(Math.floor(x * 6), Math.floor(y * 48), 48));
    // Rosettes in rows that get closer towards the tip, and lines between them.
    const row = wrap(y * 9), size = Math.abs(x - 0.5) * 1.1 + Math.abs(row) * 0.9;
    p.over(NAVY, Math.abs(Math.abs(row) - 0.46) < 0.035 ? 0.8 : 0);
    p.inside(PALE, size - 0.4, 0.03);
    p.inside(hex(0x7a4a3a), size - 0.33, 0.03);
    p.inside(PALE, size - 0.17, 0.03);
    p.inside(NAVY, size - 0.09, 0.03);
    rib(p, x);
  },
  [Layer.Clock]: (p, x, y) => {
    p.fill([238, 235, 228]);
    const dx = x - 0.5, dy = y - 0.5, far = Math.hypot(dx, dy), turn = Math.atan2(dx, dy) / (Math.PI * 2);
    p.line([180, 174, 164], box(dx, dy, 0.47, 0.47), 0.01);
    p.inside(hex(0x141a2c), far - 0.42);
    p.line([236, 232, 220], far - 0.4, 0.008);
    const hour = wrap(turn * 12) / 12, isQuarter = Math.abs(wrap(turn * 4)) < 0.1;
    p.inside([236, 232, 220], Math.max(Math.abs(hour) * far * 6.28 - (isQuarter ? 0.02 : 0.012), Math.abs(far - 0.325) - 0.045));
    // The hands are drawn by the shader, because they move.
  },
};

/** A lion with a sun that has a face behind its back. Few colours and thick edges, because it is seen from the square. */
function rib(p: Painter, x: number): void {
  // The groove between two ribs lies at the edge of the tile.
  const s = Math.abs(x - 0.5) * 2;
  p.over(NAVY, 0.45 * clamp01((s - 0.78) * 5));
  p.shade(1.12 - 0.55 * s ** 2.5);
}

function catAndSun(p: Painter, x: number, y: number): void {
  const RUST = hex(0x9a3f12), LION = hex(0xf0a030), LIGHT = hex(0xffd873), SKIN = hex(0xf7dcae);
  const ellipse = (cx: number, cy: number, w: number, h: number): number => (Math.hypot((x - cx) / w, (y - cy) / h) - 1) * Math.min(w, h);
  /** A limb between two points, thinner at its end. */
  const limb = (ax: number, ay: number, bx: number, by: number, r0: number, r1: number): number => {
    const dx = bx - ax, dy = by - ay, t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
    return Math.hypot(x - ax - dx * t, y - ay - dy * t) - r0 - (r1 - r0) * t;
  };
  p.fill(NAVY);
  p.shade(0.95 + 0.1 * grain(Math.floor(x * 24), Math.floor(y * 24), 24));
  for (const [cx, cy, r] of [[0.08, 0.92, 0.05], [0.92, 0.92, 0.05], [0.66, 0.9, 0.035], [0.94, 0.3, 0.035], [0.5, 0.07, 0.035]] as const) {
    p.inside(TURQUOISE, flower(x - cx, y - cy, r, 6));
    p.inside(PALE, Math.hypot(x - cx, y - cy) - r * 0.35);
  }

  const sx = 0.36, sy = 0.66, far = Math.hypot(x - sx, y - sy), turn = Math.atan2(y - sy, x - sx);
  // Pointed rays, every other one longer.
  const ray = Math.abs(fract((turn / Math.PI) * 9) - 0.5) * 2;
  p.inside(LIGHT, far - 0.2 - 0.11 * ray);
  p.inside(hex(0xe07818), far - 0.205);
  p.inside(SKIN, far - 0.18);
  for (const s of [-1, 1]) {
    p.inside(PALE, ellipse(sx + s * 0.07, sy + 0.03, 0.04, 0.02));
    p.inside(DARK, Math.hypot(x - sx - s * 0.07, y - sy - 0.03) - 0.017);
    if (y > sy + 0.05) p.line(DARK, Math.hypot(x - sx - s * 0.075, (y - sy - 0.03) * 1.1) - 0.055, 0.009);
  }
  p.line(hex(0xb06a3c), Math.max(Math.abs(x - sx) - 0.002, Math.abs(y - sy + 0.02) - 0.04), 0.004);
  p.inside(hex(0xc0392b), ellipse(sx, sy - 0.09, 0.03, 0.012));

  const tail = Math.min(limb(0.14, 0.4, 0.05, 0.52, 0.022, 0.018), limb(0.05, 0.52, 0.1, 0.68, 0.018, 0.015));
  const tuft = ellipse(0.11, 0.71, 0.03, 0.045);
  const behind = Math.min(limb(0.3, 0.3, 0.4, 0.1, 0.055, 0.028), limb(0.66, 0.3, 0.58, 0.1, 0.05, 0.028));
  const near = Math.min(limb(0.2, 0.3, 0.12, 0.09, 0.065, 0.03), limb(0.7, 0.34, 0.88, 0.15, 0.055, 0.03));
  const paws = Math.min(...([[0.14, 0.07], [0.42, 0.08], [0.6, 0.08], [0.91, 0.13]] as const).map(([cx, cy]) => ellipse(cx, cy, 0.045, 0.026)));
  const trunk = Math.min(ellipse(0.24, 0.35, 0.14, 0.125), ellipse(0.45, 0.36, 0.27, 0.1), ellipse(0.66, 0.41, 0.13, 0.14));
  const hx = 0.79, hy = 0.6, hd = Math.hypot(x - hx, y - hy);
  const mane = hd - 0.165 - 0.018 * Math.cos(Math.atan2(y - hy, x - hx) * 14);
  // A pale line around everything keeps the animal apart from the sun and the blue.
  p.inside(PALE, Math.min(tail, tuft, behind, near, paws, trunk, mane) - 0.014);
  p.inside(hex(0xc87818), behind);
  p.inside(LION, Math.min(tail, near, paws, trunk));
  if (trunk < 0) p.over(LIGHT, 0.55 * clamp01((0.32 - y) * 9));
  // Stripes hang from the back.
  if (trunk < -0.008 && y > 0.3 && x < 0.64) p.line(RUST, wrap((x + 0.25 * (y - 0.4)) * 13) / 13, 0.011 * clamp01((y - 0.28) * 9));
  p.inside(RUST, Math.min(tuft, mane));
  if (mane < -0.01 && hd > 0.115) p.line(LION, wrap((Math.atan2(y - hy, x - hx) / Math.PI) * 9) * 0.045, 0.006);
  for (const s of [-1, 1]) p.inside(LION, Math.hypot(x - hx - s * 0.085, y - hy - 0.095) - 0.036);
  p.inside(LION, ellipse(hx, hy, 0.105, 0.115));
  p.inside(PALE, Math.min(ellipse(hx - 0.028, hy - 0.05, 0.042, 0.034), ellipse(hx + 0.028, hy - 0.05, 0.042, 0.034)));
  p.inside(DARK, ellipse(hx, hy - 0.022, 0.027, 0.017));
  p.line(DARK, Math.max(Math.abs(x - hx), Math.abs(y - hy + 0.055) - 0.02), 0.005);
  for (const s of [-1, 1]) {
    p.inside(PALE, ellipse(hx + s * 0.045, hy + 0.03, 0.026, 0.02));
    p.inside(DARK, Math.hypot(x - hx - s * 0.045, y - hy - 0.03) - 0.013);
  }
}

/** RGBA, one layer after another, the lowest row first. Layers that nobody uses stay black, which saves time. */
export function paintTiles(used: ReadonlySet<number>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(TILE * TILE * 4 * LAYER_COUNT);
  const p = new Painter();
  for (const [key, paint] of Object.entries(PAINTS)) {
    if (!used.has(Number(key))) continue;
    let at = Number(key) * TILE * TILE * 4;
    for (let row = 0; row < TILE; row++) {
      for (let column = 0; column < TILE; column++) {
        p.a = 0;
        paint(p, (column + 0.5) / TILE, (row + 0.5) / TILE);
        out[at++] = Math.min(255, Math.max(0, p.r));
        out[at++] = Math.min(255, Math.max(0, p.g));
        out[at++] = Math.min(255, Math.max(0, p.b));
        out[at++] = Math.min(1, Math.max(0, p.a)) * 255;
      }
    }
  }
  return out;
}
