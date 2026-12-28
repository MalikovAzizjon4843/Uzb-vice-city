import type { LightPicture } from './radiance';

/** The photo goes down to this many degrees below the horizon. What is lower is never seen. */
export const LOWEST = -4;
/** Columns and rows of the coarse picture that lights the city. Rows go from straight up to the horizon. */
export const COARSE = { columns: 64, rows: 16 } as const;
/** Brighter than this is the sun itself. It is a light of its own in the game, so the photo must not light the city with it again. */
const SUN_CAP = 25;
/** Share of the sky that is taken for the sun and what it makes glow. */
const BRIGHTEST = 0.0005;

/** What the game reads next to the photo, see web/src/world/skyPhoto.ts. */
export interface SkyFacts {
  /** Degrees. The azimuth grows from the left edge of the photo to the right. */
  readonly sun: { readonly azimuth: number; readonly elevation: number };
  readonly lowest: number;
  readonly columns: number;
  readonly rows: number;
  /** Linear red, green and blue of the coarse picture. The mean light on level ground is pi. */
  readonly light: readonly number[];
  /** The photo has to be multiplied by this to fit to `light`. */
  readonly scale: number;
}

/** The picture without the sun, only with its glow. */
export function withoutSun(picture: LightPicture): LightPicture {
  const rgb = picture.rgb.slice();
  for (let i = 0; i < rgb.length; i += 3) {
    const over = Math.max(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!) / SUN_CAP;
    if (over > 1) for (let c = 0; c < 3; c++) rgb[i + c]! /= over;
  }
  return { ...picture, rgb };
}

const luminance = (rgb: Float32Array, i: number): number => 0.2126 * rgb[i]! + 0.7152 * rgb[i + 1]! + 0.0722 * rgb[i + 2]!;

export function skyFacts({ width, height, rgb }: LightPicture): SkyFacts {
  const sky = Math.floor(height / 2);
  const levels = Float32Array.from({ length: width * sky }, (_, i) => luminance(rgb, i * 3));
  const limit = levels.slice().sort()[Math.floor(levels.length * (1 - BRIGHTEST))]!;
  let x = 0, y = 0, z = 0;
  const light = new Array<number>(COARSE.columns * COARSE.rows * 3).fill(0), weights = new Float64Array(COARSE.columns * COARSE.rows);
  let ground = 0;
  const step = ((2 * Math.PI) / width) * (Math.PI / height);
  for (let row = 0; row < sky; row++) {
    const elevation = Math.PI / 2 - ((row + 0.5) / height) * Math.PI;
    const cos = Math.cos(elevation), sin = Math.sin(elevation);
    for (let column = 0; column < width; column++) {
      const i = row * width + column, level = levels[i]!, azimuth = ((column + 0.5) / width) * 2 * Math.PI;
      if (level >= limit) {
        x += level * cos * cos * Math.cos(azimuth);
        z += level * cos * cos * Math.sin(azimuth);
        y += level * cos * sin;
      }
      const cell = Math.floor((row / sky) * COARSE.rows) * COARSE.columns + Math.floor((column / width) * COARSE.columns);
      weights[cell]! += cos;
      for (let c = 0; c < 3; c++) light[cell * 3 + c]! += rgb[i * 3 + c]! * cos;
      ground += level * sin * cos * step;
    }
  }
  const scale = Math.PI / ground;
  const degrees = (v: number): number => Math.round((v * 180 * 100) / Math.PI) / 100;
  return {
    sun: { azimuth: (degrees(Math.atan2(z, x)) + 360) % 360, elevation: degrees(Math.atan2(y, Math.hypot(x, z))) },
    lowest: LOWEST, columns: COARSE.columns, rows: COARSE.rows, scale: Math.round(scale * 1e4) / 1e4,
    light: light.map((v, i) => Math.round((v / weights[Math.floor(i / 3)]!) * scale * 1e3) / 1e3),
  };
}

/**
 * Eight bits per channel for light without a limit: each colour is divided by one more than its strongest channel, and
 * then stored like any other picture. The game's shader turns it back.
 */
export function packSky({ width, height, rgb }: LightPicture): { readonly rows: number; readonly bytes: Uint8Array } {
  const rows = Math.round(((90 - LOWEST) / 180) * height);
  const bytes = new Uint8Array(width * rows * 3);
  for (let i = 0; i < width * rows * 3; i += 3) {
    const strongest = 1 + Math.max(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!);
    for (let c = 0; c < 3; c++) {
      const v = rgb[i + c]! / strongest;
      bytes[i + c] = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
    }
  }
  return { rows, bytes };
}
