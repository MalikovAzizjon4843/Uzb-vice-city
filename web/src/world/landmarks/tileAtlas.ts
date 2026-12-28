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
};

function catAndSun(p: Painter, x: number, y: number): void {
  vines(p, x * 2, y * 2);
  // Walks to the right.
  const ellipse = (cx: number, cy: number, w: number, h: number): number => (Math.hypot((x - cx) / w, (y - cy) / h) - 1) * Math.min(w, h);
  const angle = Math.atan2(y - 0.6, x - 0.4), sun = Math.hypot(x - 0.4, (y - 0.6) * 0.85);
  p.inside(PALE, sun - 0.29 - 0.03 * Math.cos(angle * 20));
  p.inside(GOLD, sun - 0.27 - 0.03 * Math.cos(angle * 20));
  p.inside(PALE, sun - 0.19);
  p.inside(hex(0xf0c989), sun - 0.175);
  // Eyes, brows and mouth of the sun.
  for (const s of [-1, 1]) {
    p.inside(DARK, ellipse(0.4 + s * 0.06, 0.68, 0.025, 0.014));
    p.line(DARK, Math.hypot(x - 0.4 - s * 0.06, y - 0.68) - 0.05 + (y < 0.7 ? 1 : 0), 0.006);
  }
  const tail = Math.hypot(x - 0.12, y - 0.55) - 0.11;
  const legs = Math.min(
    ...([[0.22, 0.16], [0.32, 0.19], [0.62, 0.19], [0.74, 0.16]] as const).map(([cx, cy]) => box(x - cx - (y - 0.2) * 0.12, y - cy, 0.032, 0.13)),
  );
  const body = Math.min(ellipse(0.45, 0.38, 0.33, 0.13), ellipse(0.66, 0.44, 0.13, 0.14), legs);
  const head = Math.min(ellipse(0.82, 0.55, 0.11, 0.12), ellipse(0.76, 0.67, 0.03, 0.04), ellipse(0.88, 0.67, 0.03, 0.04));
  const cat = Math.min(body, head, x < 0.16 || y > 0.55 ? Math.abs(tail) - 0.018 : 1);
  p.inside(NAVY, cat - 0.014);
  p.inside(hex(0xe08a2a), cat);
  if (body < -0.004 && head > 0.01) p.line(hex(0x5a2c12), wrap((x + 0.35 * Math.abs(y - 0.4)) * 11) / 11, 0.009);
  for (const cx of [0.79, 0.86]) p.inside(DARK, ellipse(cx, 0.57, 0.012, 0.014));
  p.inside(PALE, ellipse(0.83, 0.5, 0.05, 0.03));
  p.inside(DARK, ellipse(0.835, 0.515, 0.014, 0.01));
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
