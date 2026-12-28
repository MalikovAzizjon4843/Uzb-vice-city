import { Layer } from '../layers';
import type { Sculptor, Skin, Step } from '../sculptor';
import { BORDER, BRICK, DIAMONDS, MARBLE, ROOF, STAR, WRITING, addDome, addPortal } from './madrasa';
import { sidesOf } from './parts';

/**
 * The great mosque: a gate and a sanctuary with towers on both sides, facing each other across a walled yard, and two small
 * mosques with ribbed domes in the middle of its sides. Outlines are those of the map, and heights too,
 * except for the domes, which are as high as in photographs.
 */
const GATE = { half: 15.7, height: 40, depth: 14.8 } as const;
const MAIN = { half: 16.2, height: 40, depth: 12.4, x: -1.4, z: 96.6 } as const;
/** Outer edges of the yard, and how thick its walls are. */
const YARD = { x0: -52.4, x1: 50.8, z0: 7.1, z1: 134.4 } as const;
const THICK = 3.1;
const WALL = 9;

const PLAIN: Skin = { ...BRICK, glow: 0.2 };

export function buildBibikhonim(to: Sculptor): void {
  addPortal(
    to,
    {
      half: GATE.half, height: GATE.height, depth: GATE.depth, niche: 8, nicheBack: 0.6, doors: 1,
      arch: { half: 9.2, spring: 16, top: 30.5 },
      bands: [[0.9, BORDER], [2.2, { layer: Layer.Shaft }], [1.4, WRITING], [0.8, BORDER]],
      spandrel: STAR,
      sides: STAR,
    },
    0,
  );
  for (const side of [-1, 1]) addTower(to, side * 18.5, 1.2, 2.9, GATE.height + 1);
  const passage = { x0: -9.5, x1: 9, z0: GATE.depth, z1: 28.2 };
  to.box(passage.x0, passage.x1, passage.z0, passage.z1, 0, 12, { walls: PLAIN, lid: ROOF });
  to.solidBox(passage.x0, passage.x1, passage.z0, passage.z1, 0, 12);

  to.shift(MAIN.x);
  addPortal(
    to,
    {
      half: MAIN.half, height: MAIN.height, depth: MAIN.depth, niche: 9, nicheBack: 0.62, doors: 1,
      arch: { half: 9, spring: 17, top: 30.5 },
      bands: [[0.9, BORDER], [2.2, { layer: Layer.Star }], [1.4, WRITING], [0.8, BORDER]],
      spandrel: { layer: Layer.Arabesque },
      sides: STAR,
    },
    MAIN.z,
  );
  for (const side of [-1, 1]) addTower(to, side * 18.6, MAIN.z + 0.4, 3.1, MAIN.height + 1);
  to.shift(-MAIN.x);

  addHall(to, { x0: -16.1, x1: 10.5, z0: 109, z1: 133.6 }, 15);
  addGreatDome(to, -2.4, 120.2);
  for (const [x0, x1, inner] of [[-49.3, -35.6, 1], [32.8, 47.5, -1]] as const) {
    const hall = { x0, x1, z0: 55.8, z1: 70 };
    addHall(to, hall, 13);
    addSidePortal(to, inner > 0 ? x1 : x0, 62.9, inner);
    addDome(to, {
      x: inner > 0 ? -42.4 : 40.2, z: 62.9, radius: 5.05, from: 13, drum: 21.4, top: 29.4, ribs: 34,
      drumSkin: { layer: Layer.Drum, glow: 0.7, repeat: [8, 2] }, skin: { layer: Layer.FlowerRib, glow: 0.45 },
    });
  }
  addWalls(to);
}

/** Outline of the great dome as in a photograph: height and radius as shares of the whole. Fuller than the other domes. */
const GREAT_DOME = [
  [0, 0.99], [0.12, 1.025], [0.28, 1.025], [0.45, 0.97], [0.6, 0.885], [0.72, 0.785], [0.82, 0.65], [0.91, 0.45], [0.97, 0.23], [1, 0],
] as const;

/**
 * The great blue dome. Its tip is as high as the gate in front of it, so from the yard it hides, and from everywhere else it is
 * what one sees first. Smooth, on a drum with one row of huge square letters and a blue crown of small vaults.
 */
function addGreatDome(to: Sculptor, x: number, z: number): void {
  const r = 10.8, from = 15, foot = 24.2, top = 40;
  const letters: Skin = { layer: Layer.GreatLetters, glow: 0.7, repeat: [7, 1] };
  if (to.isFar) to.turned(x, z, [[from, r * 0.95], [foot, r * 0.95, letters]], 12);
  else {
    const vaults: Skin = { layer: Layer.Muqarnas, tint: 0x86a8dc, glow: 0.6, repeat: [44, 1] };
    const steps: Step[] = [
      [from, r * 0.97], [from + 0.9, r * 0.97, BORDER], [from + 0.9, r * 0.95], [20.8, r * 0.95, letters], [21.5, r * 0.95, BORDER],
      [22.9, r * 0.95, { ...WRITING, glow: 0.6 }], [foot, r * 1.01, vaults],
    ];
    to.turned(x, z, steps, 40);
  }
  const tiles: Skin = { layer: Layer.DomeTiles, glow: 0.45 };
  const outline = to.isFar ? GREAT_DOME.filter((_, i) => i % 2 === 0 || i === GREAT_DOME.length - 1) : GREAT_DOME;
  to.turned(x, z, outline.map(([up, wide]): Step => [foot + up * (top - foot), wide * r, tiles]), to.isFar ? 16 : 40);
  if (to.isFar) return;
  const gold: Skin = { layer: Layer.Plain, tint: 0xd9a83a, glow: 0.4 };
  to.turned(x, z, [[top - 0.15, 0.2], [top + 0.5, 0.45, gold], [top + 1, 0.16, gold], [top + 2.2, 0, gold]], 6);
}

/** A round tower of brick with glazed diamonds and a band of square letters, which ends where the old one broke off. */
function addTower(to: Sculptor, x: number, z: number, radius: number, height: number): void {
  const at = (y: number): number => radius * (1.04 - 0.1 * (y / height));
  const shaft: Skin = { layer: Layer.Shaft, repeat: [5, 6] };
  if (to.isFar) to.turned(x, z, [[0, at(0)], [height, at(height), shaft], [height + 0.01, 0, ROOF]], 8);
  else {
    const letters: Skin = { layer: Layer.Drum, repeat: [6, 1] };
    const steps: Step[] = [
      [0, at(0) + 0.3], [2.2, at(2) + 0.25, MARBLE], [2.4, at(2.4), MARBLE], [2.9, at(2.9), BORDER], [6, at(6), letters], [6.5, at(6.5), BORDER],
      [height - 7, at(height - 7), shaft], [height - 6.4, at(height - 6), BORDER], [height - 3, at(height - 3), letters], [height - 1, at(height), WRITING],
      [height, at(height) + 0.35, { layer: Layer.Muqarnas, repeat: [16, 1] }], [height + 0.01, 0, ROOF],
    ];
    to.turned(x, z, steps, 20);
  }
  to.solidPost(x, z, radius, height);
}

function addHall(to: Sculptor, rect: { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number }, height: number): void {
  for (const face of sidesOf(to, rect)) {
    if (to.isFar) {
      face.rect(0, 0, Infinity, height, DIAMONDS);
      continue;
    }
    face.rect(0, 0, Infinity, 1.6, MARBLE);
    face.rect(0, 1.6, Infinity, height - 1.2, DIAMONDS);
    face.rect(0, height - 1.2, Infinity, height, WRITING);
  }
  to.lid([rect.x0, rect.z0, rect.x0, rect.z1, rect.x1, rect.z1, rect.x1, rect.z0], height, ROOF);
  to.solidBox(rect.x0, rect.x1, rect.z0, rect.z1, 0, height);
}

/** The gate of a small mosque. It looks into the yard: `inner` is the way to its middle. */
function addSidePortal(to: Sculptor, x: number, z: number, inner: 1 | -1): void {
  const half = 7, height = 16.5, thick = 1.6, front = x + inner * thick;
  // Left to right as seen from the yard.
  const face = to.wall(front, z - inner * half, front, z + inner * half);
  const p = (s: number, y: number, o: number): [number, number, number] => face.at(s, y, o);
  const w = face.length, arch = { middle: w / 2, half: 3.6, spring: 7, top: 12.4 };
  if (to.isFar) face.rect(0, 0, Infinity, height, { layer: Layer.Panel });
  else {
    const [s0, y0, s1, y1] = face.frame(0, 0, w, height, [[0.6, BORDER], [1.3, WRITING]]);
    face.around(s0, y0, s1, y1, arch, { layer: Layer.Arabesque }, 10);
    face.funnel(arch, 0, arch, -1.5, 0, STAR, { layer: Layer.Muqarnas }, 10);
    face.filled(arch, 0, STAR, 10, -1.5);
    face.rect(w / 2 - 1.2, 0, w / 2 + 1.2, 4.4, { layer: Layer.Door, repeat: [2, 1] }, -1.4);
  }
  to.patch([p(0, 0, -thick), p(0, 0, 0), p(0, height, 0), p(0, height, -thick)], PLAIN);
  to.patch([p(w, 0, 0), p(w, 0, -thick), p(w, height, -thick), p(w, height, 0)], PLAIN);
  to.patch([p(w, 0, -thick), p(0, 0, -thick), p(0, height, -thick), p(w, height, -thick)], PLAIN);
  to.patch([p(0, height, 0), p(w, height, 0), p(w, height, -thick), p(0, height, -thick)], ROOF);
  to.solidBox(Math.min(x, front), Math.max(x, front), z - half, z + half, 0, height);
}

/** Brick walls around the yard: zigzag lines outside, flat arches inside. */
function addWalls(to: Sculptor): void {
  const { x0, x1, z0, z1 } = YARD, inner = { x0: x0 + THICK, x1: x1 - THICK, z0: z0 + THICK, z1: z1 - THICK };
  const outside = [[-15.7, z0, x0, z0], [x0, z0, x0, z1], [x0, z1, -16.1, z1], [10.5, z1, x1, z1], [x1, z1, x1, z0], [x1, z0, 15.7, z0]] as const;
  const inside = [
    [-15.7, inner.z0, inner.x0, inner.z0], [inner.x0, inner.z0, inner.x0, inner.z1], [inner.x0, inner.z1, -16.1, inner.z1],
    [10.5, inner.z1, inner.x1, inner.z1], [inner.x1, inner.z1, inner.x1, inner.z0], [inner.x1, inner.z0, 15.7, inner.z0],
  ] as const;
  for (const [ax, az, bx, bz] of outside) addZigzag(to, ax, az, bx, bz);
  for (const [ax, az, bx, bz] of inside) addNiches(to, bx, bz, ax, az);
  for (const [a, b, c, d] of [
    [x0, -15.7, z0, inner.z0], [15.7, x1, z0, inner.z0], [x0, -16.1, inner.z1, z1], [10.5, x1, inner.z1, z1],
    [x0, inner.x0, inner.z0, inner.z1], [inner.x1, x1, inner.z0, inner.z1],
  ] as const) {
    to.lid([a, c, a, d, b, d, b, c], WALL, ROOF);
    to.solidBox(a, b, c, d, 0, WALL);
  }
}

function addZigzag(to: Sculptor, ax: number, az: number, bx: number, bz: number): void {
  const face = to.wall(ax, az, bx, bz), zigzag: Skin = { layer: Layer.Zigzag };
  if (to.isFar) {
    face.rect(0, 0, Infinity, WALL, zigzag);
    return;
  }
  face.slab(0, 0, face.length, 1, 0, 0.12, MARBLE);
  face.rect(0, 1, Infinity, WALL - 1.1, zigzag);
  face.rect(0, WALL - 1.1, Infinity, WALL, { layer: Layer.Star, repeat: [Math.round(face.length / 1.1), 1] });
}

function addNiches(to: Sculptor, ax: number, az: number, bx: number, bz: number): void {
  const face = to.wall(ax, az, bx, bz);
  if (to.isFar) {
    face.rect(0, 0, Infinity, WALL, BRICK);
    return;
  }
  face.rect(0, WALL - 0.9, Infinity, WALL, { layer: Layer.Star, repeat: [Math.round(face.length / 0.9), 1] });
  const bays = Math.max(1, Math.round(face.length / 7.5)), pitch = face.length / bays;
  for (let i = 0; i < bays; i++) {
    const arch = { middle: (i + 0.5) * pitch, half: pitch * 0.34, spring: 4, top: 6.6 };
    face.around(i * pitch, 0, (i + 1) * pitch, WALL - 0.9, arch, BRICK, 6);
    face.funnel(arch, 0, arch, -0.45, 0, BRICK, BRICK, 6);
    face.filled(arch, 0, { ...BRICK, tint: 0xe2d4c4 }, 6, -0.45);
  }
}
