import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';

/**
 * The small texture of the ground, painted by code. Red and green are the slope of the surface, blue is its shade (half
 * is neutral) and alpha depends on the layer. The colours come from the shader, which also hides that tiles repeat.
 */
export const GroundLayer = {
  /** Alpha: cracks. */
  Asphalt: 0,
  /** Alpha: joints. */
  Slabs: 1,
  /** Alpha: joints and cracks. */
  Concrete: 2,
  /** Alpha: pebbles. */
  Soil: 3,
  /** Alpha: height of the blades, which decides what shows through at an edge. */
  Grass: 4,
} as const;
export type GroundLayer = (typeof GroundLayer)[keyof typeof GroundLayer];

export const GROUND_TILE = 512;
/** Metres that one repeat covers. */
export const GROUND_METRES = [4, 3.2, 4, 3.5, 2.4] as const;
/** Slabs on each side of one repeat. */
export const SLABS = 8;
const N = GROUND_TILE;

type Field = Float32Array<ArrayBuffer>;
type Random = () => number;

function randomFrom(seed: number): Random {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 2 ** 32;
  };
}

/** Smooth noise from 0 to 1 with this many hills on each side. It repeats without a seam. */
function noise(random: Random, hills: number, hillsDown = hills): Field {
  const lattice = Float32Array.from({ length: hills * hillsDown }, random);
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const v = (y / N) * hillsDown, y0 = Math.floor(v), fy = v - y0, sy = fy * fy * (3 - 2 * fy);
    const top = y0 * hills, bottom = ((y0 + 1) % hillsDown) * hills;
    for (let x = 0; x < N; x++) {
      const u = (x / N) * hills, x0 = Math.floor(u), fx = u - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % hills;
      const a = lattice[top + x0]!, b = lattice[top + x1]!, c = lattice[bottom + x0]!, d = lattice[bottom + x1]!;
      out[y * N + x] = a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy;
    }
  }
  return out;
}

const mix = (parts: readonly (readonly [Field, number])[]): Field => {
  const out = new Float32Array(N * N);
  for (const [field, by] of parts) for (let i = 0; i < out.length; i++) out[i]! += field[i]! * by;
  return out;
};
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const wrap = (v: number): number => ((v % N) + N) % N;

/** Walks from a point and thins out, now and then into two. */
function crack(random: Random, out: Field, x: number, y: number, turn: number, length: number, width: number): void {
  for (let step = 0; step < length; step++) {
    const w = width * (1 - step / length) + 0.5;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const at = wrap(Math.round(y) + dy) * N + wrap(Math.round(x) + dx);
        out[at] = Math.max(out[at]!, clamp01(w - Math.hypot(dx, dy) + 0.4));
      }
    }
    turn += (random() - 0.5) * 0.55;
    x += Math.cos(turn);
    y += Math.sin(turn);
    if (random() < 0.012 && length - step > 30) crack(random, out, x, y, turn + (random() < 0.5 ? 1 : -1) * (0.6 + random() * 0.6), (length - step) * 0.7, w * 0.8);
  }
}

interface Layer {
  readonly height: Field;
  /** Around 0.5. */
  readonly shade: Field;
  readonly extra: Field;
  /** How steep the relief is. */
  readonly relief: number;
}

function asphalt(random: Random): Layer {
  const stones = noise(random, 256), grit = noise(random, 128), soft = noise(random, 24), stains = noise(random, 7);
  const extra = new Float32Array(N * N);
  for (let i = 0; i < 7; i++) crack(random, extra, random() * N, random() * N, random() * 6.28, 160 + random() * 220, 0.75);
  const shade = mix([[stones, 0.26], [grit, 0.15], [soft, 0.08], [stains, 0.12]]).map((v) => 0.5 + (v - 0.3));
  return { height: mix([[stones, 0.7], [grit, 0.5], [extra, -1]]), shade, extra, relief: 0.9 };
}

function slabs(random: Random): Layer {
  const grit = noise(random, 170), soft = noise(random, 30);
  const side = N / SLABS;
  const height = new Float32Array(N * N), extra = new Float32Array(N * N), shade = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const at = y * N + x, u = x % side, v = y % side;
      const edge = Math.min(u, side - 1 - u, v, side - 1 - v);
      const joint = 1 - clamp01((edge - 0.6) / 1.4);
      extra[at] = joint;
      height[at] = clamp01(edge / 3.5) * 1.6 + grit[at]! * 0.35;
      shade[at] = 0.5 + (grit[at]! - 0.5) * 0.12 + (soft[at]! - 0.5) * 0.12 - joint * 0.2;
    }
  }
  return { height, shade, extra, relief: 0.8 };
}

function concrete(random: Random): Layer {
  const grit = noise(random, 200), soft = noise(random, 20), stains = noise(random, 5);
  const extra = new Float32Array(N * N);
  crack(random, extra, random() * N, random() * N, random() * 6.28, 300, 1);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x % (N / 2), v = y % (N / 2), edge = Math.min(u, N / 2 - 1 - u, v, N / 2 - 1 - v);
      extra[y * N + x] = Math.max(extra[y * N + x]! * 0.6, 1 - clamp01((edge - 0.5) / 1.5));
    }
  }
  const shade = mix([[grit, 0.12], [soft, 0.12], [stains, 0.16], [extra, -0.2]]).map((v) => 0.5 + v - 0.2);
  return { height: mix([[grit, 0.4], [extra, -1.2]]), shade, extra, relief: 0.6 };
}

function soil(random: Random): Layer {
  const dust = noise(random, 220), clods = noise(random, 60), soft = noise(random, 18), wide = noise(random, 6);
  const extra = new Float32Array(N * N);
  const height = mix([[dust, 0.4], [clods, 1.1], [soft, 1.6]]);
  for (let i = 0; i < 900; i++) {
    const cx = random() * N, cy = random() * N, r = 1.2 + random() * random() * 4.5, squash = 0.7 + random() * 0.5;
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const d = Math.hypot(dx * squash, dy) / r;
        if (d >= 1) continue;
        const at = wrap(Math.round(cy) + dy) * N + wrap(Math.round(cx) + dx);
        extra[at] = Math.max(extra[at]!, 1 - d * d);
        height[at] = Math.max(height[at]!, 1.6 + 1.4 * Math.sqrt(1 - d * d));
      }
    }
  }
  const shade = mix([[dust, 0.16], [clods, 0.2], [soft, 0.16], [wide, 0.12]]).map((v, i) => 0.5 + v - 0.32 + extra[i]! * 0.14);
  return { height, shade, extra, relief: 0.8 };
}

function grass(random: Random): Layer {
  const height = noise(random, 14).map((v) => v * 0.35);
  const shade = noise(random, 9).map((v) => 0.3 + v * 0.12);
  // Later blades lie on top of earlier ones, so the picture gets lighter towards the tips.
  const blades = 15_000;
  for (let i = 0; i < blades; i++) {
    let x = random() * N, y = random() * N;
    const turn = random() * 6.28, length = 9 + random() * 15, bend = (random() - 0.5) * 0.09, tone = 0.34 + (i / blades) * 0.2 + random() * 0.16;
    let direction = turn;
    for (let s = 0; s < length; s++) {
      const at = wrap(Math.round(y)) * N + wrap(Math.round(x));
      const up = s / length;
      shade[at] = tone * (0.75 + 0.45 * up);
      height[at] = 0.35 + (i / blades) * 0.35 + 0.3 * up;
      if (up < 0.6) shade[wrap(Math.round(y)) * N + wrap(Math.round(x) + 1)] = tone * 0.85;
      direction += bend;
      x += Math.cos(direction);
      y += Math.sin(direction);
    }
  }
  return { height, shade, extra: height, relief: 1.1 };
}

export function paintGround(): Uint8Array<ArrayBuffer> {
  const layers = [asphalt, slabs, concrete, soil, grass].map((paint, i) => paint(randomFrom(71 + i * 977)));
  const out = new Uint8Array(N * N * 4 * layers.length);
  layers.forEach(({ height, shade, extra, relief }, l) => {
    let sum = 0;
    for (const v of shade) sum += v;
    // Far away only the average is left, and it must not change the colour.
    const middle = 0.5 - sum / shade.length;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const at = y * N + x, to = (l * N * N + at) * 4;
        const sx = height[y * N + ((x + N - 1) % N)]! - height[y * N + ((x + 1) % N)]!;
        const sz = height[((y + N - 1) % N) * N + x]! - height[((y + 1) % N) * N + x]!;
        out[to] = Math.round(clamp01(0.5 + sx * relief * 0.5) * 255);
        out[to + 1] = Math.round(clamp01(0.5 + sz * relief * 0.5) * 255);
        out[to + 2] = Math.round(clamp01(shade[at]! + middle) * 255);
        out[to + 3] = Math.round(clamp01(extra[at]!) * 255);
      }
    }
  });
  return out;
}

export function createGroundTexture(): DataArrayTexture {
  const texture = new DataArrayTexture(paintGround(), N, N, GROUND_METRES.length);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  // The ground is always seen at a flat angle.
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
