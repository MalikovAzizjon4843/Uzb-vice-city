import { Tile } from './build/facades';

/**
 * The one texture of all facades, painted by code. Each layer is one bay of one floor and repeats in both directions.
 *
 * The channels are not colours but how much of a texel is wall, glass, frame and accent, each already multiplied by its
 * shade. The shader brings the colours, so every building has its own, and averaging texels at a distance stays right.
 */
export const TILE_SIZE = 256;
/** The wall channel is stored darker by this, which leaves room for highlights. */
export const WALL_GAIN = 1.2;
export const SIGN_COUNT = 8;
export const LAYERS = Object.keys(Tile).length;

const N = TILE_SIZE;
const WALL = 0, GLASS = 1, FRAME = 2, ACCENT = 3;
type Channel = 0 | 1 | 2 | 3;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const step = (from: number, to: number, v: number): number => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};
/** Random but always the same, and periodic, so that tiles have no seams. */
function grain(x: number, y: number, period: number): number {
  const a = ((x % period) + period) % period, b = ((y % period) + period) % period;
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Coordinates run from 0 to 1: x along the wall, y up from the floor. */
class Painter {
  readonly #out: Uint8Array;

  constructor(out: Uint8Array) {
    this.#out = out;
  }

  /** Paints every texel of a box with what `paint` says: null leaves it, [channel, shade] replaces it. */
  each(x0: number, y0: number, x1: number, y1: number, paint: (x: number, y: number) => readonly [Channel, number] | null): void {
    const [c0, c1] = [Math.max(0, Math.round(x0 * N)), Math.min(N, Math.round(x1 * N))];
    const [r0, r1] = [Math.max(0, Math.round(y0 * N)), Math.min(N, Math.round(y1 * N))];
    for (let r = r0; r < r1; r++) {
      for (let c = c0; c < c1; c++) {
        const p = paint((c + 0.5) / N, (r + 0.5) / N);
        if (!p) continue;
        const at = (r * N + c) * 4;
        this.#out.fill(0, at, at + 4);
        this.#out[at + p[0]] = Math.round(clamp01(p[0] === WALL ? p[1] / WALL_GAIN : p[1]) * 255);
      }
    }
  }

  rect(x0: number, y0: number, x1: number, y1: number, channel: Channel, shade: number): void {
    this.each(x0, y0, x1, y1, () => [channel, shade]);
  }

  /** Multiplies what is there. */
  shade(x0: number, y0: number, x1: number, y1: number, by: number | ((x: number, y: number) => number)): void {
    for (let r = Math.max(0, Math.round(y0 * N)); r < Math.min(N, Math.round(y1 * N)); r++) {
      for (let c = Math.max(0, Math.round(x0 * N)); c < Math.min(N, Math.round(x1 * N)); c++) {
        const f = typeof by === 'number' ? by : by((c + 0.5) / N, (r + 0.5) / N);
        for (let k = 0; k < 4; k++) this.#out[(r * N + c) * 4 + k] = Math.min(255, this.#out[(r * N + c) * 4 + k]! * f);
      }
    }
  }

  plaster(shade = 0.96): void {
    this.each(0, 0, 1, 1, (x, y) => [WALL, shade + 0.05 * (grain(Math.floor(x * 64), Math.floor(y * 64), 64) - 0.5)]);
  }

  /** Prefabricated concrete: one slab per bay and floor, with open joints. */
  panel(): void {
    this.plaster(0.97);
    this.shade(0, 0, 1, 0.012, 0.62);
    this.shade(0, 0.988, 1, 1, 0.72);
    this.shade(0, 0, 0.01, 1, 0.66);
    this.shade(0.99, 0, 1, 1, 0.66);
  }

  brick(): void {
    this.each(0, 0, 1, 1, (x, y) => {
      const row = Math.floor(y * 32), along = x * 12 + (row % 2) * 0.5;
      const joint = y * 32 - row < 0.16 || along - Math.floor(along) < 0.05;
      return [WALL, joint ? 1.04 : 0.82 + 0.17 * grain(Math.floor(along), row, 12)];
    });
  }

  /** Big stone blocks with deep joints. */
  stone(rows = 5): void {
    this.each(0, 0, 1, 1, (x, y) => {
      const row = Math.floor(y * rows), along = x * 2 + (row % 2) * 0.5;
      const v = y * rows - row, u = along - Math.floor(along);
      const joint = v < 0.07 || u < 0.02;
      return [WALL, joint ? 0.62 : 0.93 + (v > 0.9 ? 0.09 : 0) + 0.04 * grain(Math.floor(along), row, 2)];
    });
  }

  /** Glass in a frame, set back into the wall, with a sill. `bars` and `rails` are shares of the opening. */
  window(x0: number, y0: number, x1: number, y1: number, bars: readonly number[], rails: readonly number[] = [], sill = true): void {
    const f = 0.016, w = x1 - x0, h = y1 - y0;
    // The reveal.
    this.rect(x0 - 0.018, y0, x1 + 0.018, y1 + 0.018, WALL, 0.55);
    this.rect(x0, y0, x1, y1, FRAME, 0.92);
    this.each(x0 + f, y0 + f, x1 - f, y1 - f, (x, y) => {
      const u = (x - x0) / w, v = (y - y0) / h;
      if (bars.some((b) => Math.abs(u - b) * w < f * 0.6) || rails.some((b) => Math.abs(v - b) * h < f * 0.6)) return [FRAME, 0.88];
      return [GLASS, 1];
    });
    // The lintel shades the top of the pane.
    this.shade(x0, y1 - 0.05, x1, y1, (_x, y) => 0.6 + 0.4 * ((y1 - y) / 0.05));
    if (!sill) return;
    this.rect(x0 - 0.035, y0 - 0.022, x1 + 0.035, y0, WALL, 1.12);
    this.shade(x0 - 0.035, y0 - 0.06, x1 + 0.035, y0 - 0.022, (_x, y) => 0.72 + 0.28 * ((y0 - 0.022 - y) / 0.038));
  }

  /** The outer unit of an air conditioner with its shadow. */
  airConditioner(x: number, y: number): void {
    const w = 0.24, h = 0.15;
    this.shade(x + 0.012, y - 0.03, x + w + 0.012, y + h - 0.02, 0.66);
    this.rect(x, y, x + w, y + h, WALL, 1.14);
    this.each(x + 0.02, y + 0.015, x + w - 0.07, y + h - 0.015, (px, py) => {
      const r = Math.hypot((px - x - 0.095) / 0.075, (py - y - h / 2) / 0.066);
      return r > 1 ? null : [WALL, r < 0.25 ? 0.6 : 0.3 + 0.14 * (Math.floor(r * 7) % 2)];
    });
    this.rect(x + 0.03, y - 0.02, x + 0.05, y, WALL, 0.4);
    this.rect(x + w - 0.05, y - 0.02, x + w - 0.03, y, WALL, 0.4);
  }

  /** A balcony from the front: door and window behind, the parapet in front. */
  balcony(glazed: boolean): void {
    this.rect(0.05, 0.03, 0.95, 0.93, WALL, 0.5);
    this.window(0.12, 0.05, 0.36, 0.78, [], [0.35], false);
    this.window(0.42, 0.34, 0.88, 0.78, [0.5], [], false);
    this.shade(0.05, 0.6, 0.95, 0.93, (_x, y) => 1 - 0.5 * step(0.6, 0.93, y));
    if (glazed) this.window(0.05, 0.36, 0.95, 0.93, [0.25, 0.5, 0.75], [0.72], false);
    this.rect(0.03, 0.03, 0.97, 0.36, ACCENT, 0.95);
    for (let i = 1; i < 12; i++) this.rect(0.03 + i * 0.0783 - 0.004, 0.05, 0.03 + i * 0.0783 + 0.004, 0.33, ACCENT, 0.7);
    this.rect(0.02, 0.35, 0.98, 0.375, FRAME, 0.95);
    this.rect(0.02, 0, 0.98, 0.035, WALL, 1.05);
  }

  /** Eight-pointed stars in relief, `cells` across. */
  naqsh(x0: number, y0: number, x1: number, y1: number, cells: number): void {
    this.each(x0, y0, x1, y1, (x, y) => {
      const size = (x1 - x0) / cells;
      const u = Math.abs((((x - x0) / size) % 1) - 0.5), v = Math.abs((((y - y0) / size) % 1) - 0.5);
      const star = Math.min(Math.max(u, v) / 0.33, (u + v) / 0.467);
      if (star < 0.42) return [WALL, 1.08];
      if (star < 0.86) return [ACCENT, 0.95];
      if (star < 1) return [WALL, 1.12];
      // Small diamonds between the stars.
      return 1 - u - v < 0.22 ? [ACCENT, 0.72] : [WALL, 0.8];
    });
  }

  /** A concrete sun screen. `bar` says how close a point of a cell (-0.5..0.5) is to the middle of a bar. */
  screen(x0: number, y0: number, x1: number, y1: number, cells: number, bar: (u: number, v: number) => number, width: number): void {
    const size = (x1 - x0) / cells;
    this.each(x0, y0, x1, y1, (x, y) => {
      const at = (dy: number): number => bar((((x - x0) / size) % 1) - 0.5, ((((y - y0 + dy) / size) % 1 + 1) % 1) - 0.5);
      if (at(0) < width) return [WALL, 1.06];
      // The bars throw a shadow on what is behind them.
      return at(0.018) < width ? [WALL, 0.3] : [GLASS, 0.62];
    });
  }

  door(x0: number, x1: number, top: number, channel: Channel = ACCENT): void {
    this.rect(x0 - 0.03, 0, x1 + 0.03, top + 0.03, WALL, 0.6);
    this.rect(x0, 0, x1, top, channel, 0.6);
    const middle = (x0 + x1) / 2;
    for (const [a, b] of [[x0, middle], [middle, x1]] as const) {
      this.rect(a + 0.012, 0.012, b - 0.012, top - 0.012, channel, 0.85);
      this.rect(a + 0.035, top * 0.5, b - 0.035, top - 0.05, GLASS, 0.9);
      this.rect(a + 0.035, 0.05, b - 0.035, top * 0.42, channel, 0.7);
    }
  }

  /** The front of a shop. The band above it is filled by the shader with a sign. */
  shop(kind: 'wide' | 'split' | 'door'): void {
    this.rect(0, 0, 1, 1, WALL, 0.96);
    this.rect(0, 0, 1, 0.1, WALL, 0.7);
    this.rect(0.03, 0.02, 0.97, 0.76, FRAME, 0.4);
    if (kind === 'door') {
      this.rect(0.05, 0.12, 0.3, 0.74, GLASS, 1);
      this.rect(0.7, 0.12, 0.95, 0.74, GLASS, 1);
      this.rect(0.34, 0.02, 0.495, 0.66, GLASS, 0.92);
      this.rect(0.505, 0.02, 0.66, 0.66, GLASS, 0.92);
      this.rect(0.465, 0.24, 0.48, 0.42, FRAME, 1);
      this.rect(0.52, 0.24, 0.535, 0.42, FRAME, 1);
    } else {
      this.rect(0.05, 0.12, 0.95, 0.74, GLASS, 1);
      for (const x of kind === 'wide' ? [0.5] : [0.35, 0.65]) this.rect(x - 0.008, 0.12, x + 0.008, 0.74, FRAME, 0.4);
      // Goods on shelves behind the glass.
      const rows = kind === 'wide' ? 2 : 3;
      this.each(0.07, 0.13, 0.93, 0.13 + rows * 0.13, (x, y) => {
        const row = Math.floor((y - 0.13) / 0.13), column = Math.floor(x * 22);
        const height = 0.35 + 0.5 * grain(column, row + rows, 22);
        const v = (y - 0.13) / 0.13 - row;
        if (v < 0.07) return [FRAME, 0.5];
        return v < height && x * 22 - column > 0.14 ? [grain(column, row, 22) > 0.5 ? ACCENT : FRAME, 0.42] : null;
      });
    }
    this.rect(0, 0.76, 1, 0.98, FRAME, 0.55);
  }

  /** Half a round column on each edge of the tile, so that a whole one stands between two bays. */
  columns(from: number, to: number): void {
    const r = 0.105;
    this.shade(r, from, r + 0.06, to, (x) => 0.7 + 0.3 * ((x - r) / 0.06));
    this.shade(1 - r - 0.06, from, 1 - r, to, (x) => 0.7 + 0.3 * ((1 - r - x) / 0.06));
    this.each(0, from, 1, to, (x) => {
      const d = Math.min(x, 1 - x) / r;
      if (d > 1) return null;
      const flute = 0.05 * Math.cos(Math.asin(d) * 14);
      return [WALL, 0.72 + 0.44 * Math.sqrt(1 - d * d) + flute];
    });
  }
}

/** Bars of the sun screens, as a distance from a point of a cell to the nearest one. */
const starBars = (u: number, v: number): number => {
  const a = Math.abs(u), b = Math.abs(v);
  return Math.min(Math.abs(Math.max(a, b) - 0.29), Math.abs(a + b - 0.41) / 1.414, Math.max(Math.min(a, b), 0.41 - Math.max(a, b)));
};
const ringBars = (u: number, v: number): number => {
  const a = Math.abs(u), b = Math.abs(v);
  return Math.min(Math.abs(Math.hypot(a, b) - 0.46), Math.abs(Math.hypot(a - 0.5, b - 0.5) - 0.24));
};

const PAINT: Readonly<Record<keyof typeof Tile, (p: Painter) => void>> = {
  PlasterWall: (p) => p.plaster(),
  PanelWall: (p) => p.panel(),
  BrickWall: (p) => p.brick(),
  StoneWall: (p) => p.stone(),

  PanelWindow(p) {
    p.panel();
    p.window(0.25, 0.28, 0.75, 0.8, [0.5], [0.72]);
  },
  PanelWindowAc(p) {
    p.panel();
    p.window(0.25, 0.28, 0.75, 0.8, [0.36]);
    p.airConditioner(0.5, 0.06);
  },
  PanelWide(p) {
    p.panel();
    p.window(0.14, 0.28, 0.86, 0.8, [0.33, 0.67]);
  },
  PanelOrnament(p) {
    p.panel();
    p.naqsh(0.1, 0.03, 0.9, 0.23, 4);
    p.window(0.2, 0.3, 0.8, 0.82, [0.5]);
  },
  PanelBalcony(p) {
    p.panel();
    p.balcony(false);
  },
  PanelLoggia(p) {
    p.panel();
    p.balcony(true);
  },
  PanelStairs(p) {
    p.panel();
    p.screen(0.26, 0, 0.74, 0.96, 3, starBars, 0.075);
  },
  PanelDoor(p) {
    p.panel();
    p.door(0.28, 0.72, 0.66);
    p.screen(0.26, 0.8, 0.74, 0.96, 3, starBars, 0.075);
  },
  PanelNaqsh(p) {
    p.panel();
    p.naqsh(0, 0, 1, 1, 2);
  },

  BrickWindow(p) {
    p.brick();
    p.rect(0.2, 0.22, 0.8, 0.88, WALL, 1.14);
    p.window(0.27, 0.28, 0.73, 0.81, [0.5], [0.7]);
  },
  BrickWindowAc(p) {
    p.brick();
    p.rect(0.2, 0.22, 0.8, 0.88, WALL, 1.14);
    p.window(0.27, 0.28, 0.73, 0.81, [0.5]);
    p.airConditioner(0.7, 0.04);
  },
  BrickArch(p) {
    p.brick();
    const arch = (x: number, y: number, r: number): boolean => y < 0.62 || Math.hypot((x - 0.5) / r, (y - 0.62) / (r * 1.0)) < 1;
    p.each(0.2, 0.2, 0.8, 0.95, (x, y) => (arch(x, y, 0.3) ? [WALL, 1.14] : null));
    p.each(0.27, 0.26, 0.73, 0.9, (x, y) => (arch(x, y, 0.23) ? [FRAME, 0.9] : null));
    p.each(0.29, 0.28, 0.71, 0.88, (x, y) =>
      Math.abs(x - 0.5) > 0.009 && Math.abs(y - 0.62) > 0.009 && arch(x, y, 0.21) ? [GLASS, 1] : null);
    p.rect(0.18, 0.18, 0.82, 0.21, WALL, 1.15);
    p.shade(0.18, 0.14, 0.82, 0.18, 0.74);
  },
  BrickBalcony(p) {
    p.brick();
    p.balcony(false);
  },
  BrickDoor(p) {
    p.brick();
    p.rect(0.2, 0, 0.8, 0.78, WALL, 1.14);
    p.door(0.29, 0.71, 0.68);
  },

  Curtain(p) {
    p.rect(0, 0, 1, 1, GLASS, 1);
    p.rect(0, 0, 1, 0.16, GLASS, 0.55);
    for (const x of [0, 0.5]) p.rect(x, 0, x + 0.018, 1, FRAME, 0.5);
    p.rect(0.982, 0, 1, 1, FRAME, 0.5);
    for (const y of [0, 0.16]) p.rect(0, y, 1, y + 0.016, FRAME, 0.5);
  },
  CurtainBand(p) {
    p.rect(0, 0, 1, 1, WALL, 1);
    p.shade(0, 0.28, 1, 0.31, 0.6);
    p.rect(0, 0.31, 1, 0.96, GLASS, 1);
    p.rect(0, 0.93, 1, 0.96, GLASS, 0.4);
    for (const x of [0, 0.333, 0.667]) p.rect(x, 0.31, x + 0.014, 0.96, FRAME, 0.55);
    p.rect(0.496, 0, 0.504, 0.28, WALL, 0.7);
  },
  CurtainGrid(p) {
    p.rect(0, 0, 1, 1, WALL, 1);
    p.rect(0.13, 0.03, 0.87, 0.2, WALL, 0.72);
    p.window(0.14, 0.22, 0.86, 0.94, [0.5], [], false);
    p.shade(0, 0, 1, 0.012, 0.75);
  },
  CurtainPier(p) {
    p.rect(0, 0, 1, 1, WALL, 0.86);
    for (const y of [0, 0.33, 0.66]) p.shade(0, y, 1, y + 0.014, 0.7);
    p.rect(0.42, 0, 0.58, 1, GLASS, 0.9);
    p.rect(0.41, 0, 0.425, 1, FRAME, 0.5);
    p.rect(0.575, 0, 0.59, 1, FRAME, 0.5);
  },
  Crown(p) {
    p.rect(0, 0, 1, 1, WALL, 0.42);
    for (let i = 0; i < 8; i++) p.rect(i / 8, 0, i / 8 + 0.06, 1, WALL, 1.02);
    p.rect(0, 0, 1, 0.07, WALL, 1.1);
    p.rect(0, 0.9, 1, 1, WALL, 1.1);
  },
  Lobby(p) {
    p.rect(0, 0, 1, 1, FRAME, 0.4);
    p.rect(0.03, 0.02, 0.97, 0.82, GLASS, 1);
    for (const x of [0.25, 0.5, 0.75]) p.rect(x - 0.008, 0, x + 0.008, 0.82, FRAME, 0.55);
    p.rect(0, 0.66, 1, 0.68, FRAME, 0.55);
    p.rect(0, 0.84, 1, 1, ACCENT, 0.8);
  },

  CivicBase(p) {
    p.stone();
    p.window(0.27, 0.3, 0.73, 0.82, [0.5], [0.7]);
  },
  CivicTall(p) {
    p.plaster(0.9);
    p.rect(0.23, 0, 0.77, 1, WALL, 1.02);
    p.window(0.29, 0.14, 0.71, 0.92, [0.5], [0.3, 0.72]);
    p.columns(0, 1);
  },
  CivicTop(p) {
    p.plaster(0.9);
    p.rect(0.23, 0, 0.77, 0.74, WALL, 1.02);
    p.window(0.29, 0.12, 0.71, 0.66, [0.5], [0.7]);
    p.columns(0, 0.76);
    // Capitals and the beam that they carry.
    p.rect(0, 0.74, 0.13, 0.81, WALL, 1.16);
    p.rect(0.87, 0.74, 1, 0.81, WALL, 1.16);
    p.rect(0, 0.81, 1, 1, WALL, 1.04);
    p.shade(0, 0.785, 1, 0.81, 0.7);
    p.naqsh(0, 0.85, 1, 0.95, 10);
  },
  CivicPlain(p) {
    p.plaster(0.97);
    p.rect(0.21, 0.06, 0.79, 0.94, WALL, 1.12);
    p.window(0.28, 0.12, 0.72, 0.86, [0.5], [0.7]);
    p.shade(0, 0, 1, 0.015, 0.75);
  },
  CivicDoor(p) {
    p.stone();
    p.rect(0.12, 0, 0.88, 0.94, WALL, 1.1);
    p.door(0.2, 0.8, 0.84);
  },

  ShopWide: (p) => p.shop('wide'),
  ShopSplit: (p) => p.shop('split'),
  ShopDoor: (p) => p.shop('door'),
  ShopUpper(p) {
    p.plaster();
    p.rect(0, 0, 1, 0.06, ACCENT, 0.8);
    p.window(0.1, 0.24, 0.9, 0.82, [0.25, 0.75]);
  },

  YardWall(p) {
    p.plaster();
    p.rect(0, 0, 1, 0.16, WALL, 0.72);
    p.rect(0, 0.16, 1, 0.175, WALL, 1.12);
  },
  YardWindow(p) {
    p.plaster();
    p.rect(0, 0, 1, 0.16, WALL, 0.72);
    p.rect(0, 0.16, 1, 0.175, WALL, 1.12);
    p.window(0.34, 0.36, 0.66, 0.78, [0.5]);
    for (const x of [0.19, 0.67]) {
      p.rect(x, 0.35, x + 0.14, 0.79, ACCENT, 0.9);
      for (let i = 0; i < 9; i++) p.rect(x + 0.02, 0.38 + i * 0.043, x + 0.12, 0.39 + i * 0.043, ACCENT, 0.6);
    }
  },
  YardGate(p) {
    p.plaster();
    p.rect(0.03, 0, 0.97, 0.88, WALL, 1.1);
    p.rect(0.08, 0, 0.92, 0.82, ACCENT, 0.5);
    for (const x of [0.09, 0.505]) {
      p.rect(x, 0.015, x + 0.405, 0.81, ACCENT, 0.9);
      for (const [y, h] of [[0.05, 0.28], [0.38, 0.38]] as const) {
        p.rect(x + 0.04, y, x + 0.365, y + h, ACCENT, 0.66);
        p.each(x + 0.05, y + 0.01, x + 0.355, y + h - 0.01, (px, py) => {
          const r = Math.abs((px - x - 0.2025) / 0.15) + Math.abs((py - y - h / 2) / (h / 2));
          return r < 0.95 && r > 0.72 ? [ACCENT, 1] : r < 0.3 ? [FRAME, 0.8] : null;
        });
      }
    }
  },

  LatticeStar(p) {
    p.plaster(1);
    p.screen(0, 0.06, 1, 0.94, 4, starBars, 0.085);
  },
  LatticeRings(p) {
    p.plaster(1);
    p.screen(0, 0.06, 1, 0.94, 3, ringBars, 0.05);
  },
  Fins(p) {
    p.plaster(1);
    p.window(0, 0.3, 1, 0.9, [0.5], [], false);
    for (let i = 0; i < 4; i++) {
      const x = i / 4;
      p.shade(x + 0.05, 0.03, x + 0.13, 0.97, (px) => 0.45 + 0.55 * ((px - x - 0.05) / 0.08));
      p.rect(x, 0.03, x + 0.05, 0.97, WALL, 1.1);
    }
  },
  ScreenBase(p) {
    p.stone(4);
    p.window(0.08, 0.2, 0.92, 0.86, [0.33, 0.67], [0.74]);
  },
  ScreenDoor(p) {
    p.stone(4);
    p.rect(0.06, 0, 0.94, 0.86, FRAME, 0.45);
    p.window(0.08, 0, 0.92, 0.84, [0.25, 0.5, 0.75], [0.76], false);
  },

  ShedWall(p) {
    p.each(0, 0, 1, 1, (x) => [WALL, 0.86 + 0.14 * Math.cos(x * Math.PI * 2 * 14)]);
    p.rect(0, 0, 1, 0.12, WALL, 0.65);
  },
  ShedStrip(p) {
    PAINT.ShedWall(p);
    p.window(0.04, 0.6, 0.96, 0.84, [0.25, 0.5, 0.75], [], false);
  },
  ShedGate(p) {
    PAINT.ShedWall(p);
    p.rect(0.08, 0, 0.92, 0.84, ACCENT, 0.5);
    for (let i = 0; i < 9; i++) p.rect(0.1, i * 0.091 + 0.008, 0.9, i * 0.091 + 0.083, ACCENT, 0.86);
  },

  MonumentWall: (p) => p.brick(),
  MonumentNiche(p) {
    p.brick();
    // A pointed arch: two circles whose centres lie on the other side.
    const arch = (x: number, y: number, half: number): boolean =>
      Math.abs(x - 0.5) < half && (y < 0.5 || Math.hypot(Math.abs(x - 0.5) + half * 0.6, y - 0.5) < half * 1.6);
    p.each(0.12, 0, 0.88, 0.98, (x, y) => (Math.abs(x - 0.5) < 0.36 && y < 0.95 ? [ACCENT, 0.85] : [WALL, 1.1]));
    p.each(0.16, 0, 0.84, 0.93, (x, y) => (arch(x, y, 0.31) ? [WALL, 1.1] : null));
    p.each(0.2, 0, 0.8, 0.9, (x, y) => (arch(x, y, 0.27) ? [WALL, 0.55 + 0.25 * y] : null));
    p.screen(0.34, 0.12, 0.66, 0.44, 3, starBars, 0.08);
  },
  Frieze(p) {
    p.brick();
    p.rect(0, 0.4, 1, 0.94, WALL, 1.12);
    p.naqsh(0, 0.43, 1, 0.91, 2);
  },

  Signs(p) {
    p.rect(0, 0, 1, 1, ACCENT, 0.9);
    SIGNS.forEach((word, row) => {
      const dot = 4, left = Math.round((N - (word.length * 6 - 1) * dot) / 2), bottom = (row * N) / SIGN_COUNT + 2;
      [...word].forEach((letter, i) => {
        GLYPHS[letter]!.split(' ').forEach((line, down) => {
          [...line].forEach((mark, across) => {
            if (mark !== '#') return;
            const x = left + (i * 6 + across) * dot, y = bottom + (6 - down) * dot;
            p.rect(x / N, y / N, (x + dot) / N, (y + dot) / N, FRAME, 1);
          });
        });
      });
    });
  },
};

/** What a shop sells, never a name. */
export const SIGNS = ["DO'KON", 'NON', 'DORIXONA', 'KIYIMLAR', 'MEVALAR', 'KITOBLAR', 'CHOYXONA', 'GULLAR'] as const;

const GLYPHS: Readonly<Record<string, string>> = {
  A: '.###. #...# #...# ##### #...# #...# #...#',
  B: '####. #...# #...# ####. #...# #...# ####.',
  C: '.###. #...# #.... #.... #.... #...# .###.',
  D: '####. #...# #...# #...# #...# #...# ####.',
  E: '##### #.... #.... ####. #.... #.... #####',
  G: '.###. #...# #.... #.### #...# #...# .###.',
  H: '#...# #...# #...# ##### #...# #...# #...#',
  I: '.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.',
  K: '#...# #..#. #.#.. ##... #.#.. #..#. #...#',
  L: '#.... #.... #.... #.... #.... #.... #####',
  M: '#...# ##.## #.#.# #.#.# #...# #...# #...#',
  N: '#...# ##..# #.#.# #..## #...# #...# #...#',
  O: '.###. #...# #...# #...# #...# #...# .###.',
  R: '####. #...# #...# ####. #.#.. #..#. #...#',
  T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
  U: '#...# #...# #...# #...# #...# #...# .###.',
  V: '#...# #...# #...# #...# #...# .#.#. ..#..',
  X: '#...# #...# .#.#. ..#.. .#.#. #...# #...#',
  Y: '#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..',
  "'": '..#.. ..#.. .#... ..... ..... ..... .....',
};

/** All layers one after another, four bytes per texel, bottom row first. */
export function paintAtlas(): Uint8Array<ArrayBuffer> {
  const bytes = N * N * 4;
  const out = new Uint8Array(bytes * LAYERS);
  for (const [name, layer] of Object.entries(Tile)) {
    PAINT[name as keyof typeof Tile](new Painter(out.subarray(layer * bytes, (layer + 1) * bytes)));
  }
  return out;
}
