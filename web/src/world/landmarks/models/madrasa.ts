import { Layer } from '../layers';
import type { Arch, Face, Sculptor, Skin, Step } from '../sculptor';

/** What the madrasas of one square have in common. */

export const BRICK: Skin = { layer: Layer.Brick };
export const DIAMONDS: Skin = { layer: Layer.Diamonds };
export const MARBLE: Skin = { layer: Layer.Marble };
export const BORDER: Skin = { layer: Layer.Border };
export const WRITING: Skin = { layer: Layer.Writing };
/** Flowers on blue. */
const VINES: Skin = { layer: Layer.Arabesque };
export const STAR: Skin = { layer: Layer.Star };
/** Flat roofs are of clay and get no light at night. */
export const ROOF: Skin = { layer: Layer.Plain, tint: 0xb39a7c, glow: 0.04 };
const TURQUOISE = 0x5fd0d2;
/** The sky hardly reaches into niches. */
const SHADE = 0xb8b0a8;

/** Lamps stand on the ground close to the walls, so the light fades with the height. */
export const floodlight = (y: number): number => 0.26 + 0.74 * Math.exp(-Math.max(0, y) / 12);

export interface Portal {
  readonly half: number;
  readonly height: number;
  /** Depth of the whole block behind its front. */
  readonly depth: number;
  readonly arch: { readonly half: number; readonly spring: number; readonly top: number };
  /** Bands around the front, from the outside in. */
  readonly bands: readonly (readonly [number, Skin])[];
  readonly spandrel: Skin;
  /** How deep the niche is, and how much smaller its back is. */
  readonly niche: number;
  readonly nicheBack: number;
  /** Rows of small arches at the back of the niche. */
  readonly doors: 1 | 2;
  readonly sides?: Skin;
}

const DADO = 1.9;

/** The tall gate: a frame of bands, a pointed arch and a deep niche behind it. */
export function addPortal(to: Sculptor, p: Portal, z0: number): void {
  const { half, height, depth } = p;
  const face = to.wall(half, z0, -half, z0);
  const arch: Arch = { middle: half, ...p.arch };
  const segments = to.isFar ? 6 : 20;
  if (to.isFar) {
    face.rect(0, 0, half - arch.half, height, { layer: Layer.Panel });
    face.rect(half + arch.half, 0, 2 * half, height, { layer: Layer.Panel });
    face.around(half - arch.half - 0.01, 0, half + arch.half + 0.01, height, arch, p.spandrel, segments);
  } else {
    // Below, all is of marble and stands out a little.
    for (const [from, end] of [[0, half - arch.half], [half + arch.half, 2 * half]] as const) face.slab(from, 0, end, DADO, 0, 0.14, MARBLE);
    const [s0, y0, s1, y1] = face.frame(0, DADO, 2 * half, height, p.bands);
    face.around(s0, y0, s1, y1, arch, p.spandrel, segments);
    // A twisted rope runs along the edge of the arch.
    const rope: Skin = { layer: Layer.Border, tint: 0xf4ead2 };
    const outer: Arch = { ...arch, half: arch.half + 0.32, top: arch.top + 0.4 };
    face.funnel(outer, 0, outer, 0.16, DADO, rope, rope, segments);
    face.funnel(outer, 0.16, arch, 0.16, DADO, rope, rope, segments);
    // The ends of the block stand out like a thin frame.
    face.slab(-0.02, height, 2 * half + 0.02, height + 0.45, -0.5, 0.12, { layer: Layer.Border });
  }

  const back: Arch = { ...arch, half: arch.half * p.nicheBack, spring: arch.spring * 0.94, top: arch.spring + (arch.top - arch.spring) * 0.55 };
  const lit = { glow: 0.95 };
  const vault: Skin = { layer: Layer.Muqarnas, glow: 0.85 };
  if (to.isFar) {
    face.funnel(arch, 0, back, -p.niche, 0, { ...DIAMONDS, ...lit }, vault, segments);
    face.filled(back, 0, { ...DIAMONDS, ...lit }, segments, -p.niche);
  } else {
    const edge: Arch = { ...arch };
    face.funnel(edge, 0.16, edge, -1.1, 0, { layer: Layer.Star, ...lit }, { layer: Layer.Arabesque, ...lit }, segments);
    // Two steps make the half dome rounder than one.
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    const middle: Arch = {
      middle: half, half: mix(arch.half, back.half, 0.42), spring: mix(arch.spring, back.spring, 0.5), top: mix(arch.top, back.top, 0.28),
    };
    const deep = mix(-1.1, -p.niche, 0.62);
    face.funnel(edge, -1.1, middle, deep, 0, { layer: Layer.Panel, ...lit }, vault, segments);
    face.funnel(middle, deep, back, -p.niche, 0, { layer: Layer.Panel, ...lit }, vault, segments);
    addNicheBack(to, face, back, -p.niche, p.doors, segments);
  }

  const sides = p.sides ?? DIAMONDS;
  to.wall(-half, z0, -half, z0 + depth).rect(0, 0, Infinity, height, sides);
  to.wall(half, z0 + depth, half, z0).rect(0, 0, Infinity, height, sides);
  to.wall(-half, z0 + depth, half, z0 + depth).rect(0, 0, Infinity, height, { ...BRICK, glow: 0.25 });
  to.lid([-half, z0, -half, z0 + depth, half, z0 + depth, half, z0], height, ROOF);

  // Both legs, the wall behind the niche, and what is above the arch.
  to.solidBox(arch.half, half, z0, z0 + depth, 0, height);
  to.solidBox(-half, -arch.half, z0, z0 + depth, 0, height);
  to.solidBox(-arch.half, arch.half, z0 + p.niche, z0 + depth, 0, height);
  to.solidBox(-arch.half, arch.half, z0, z0 + p.niche, arch.spring + (arch.top - arch.spring) * 0.6, height);
}

function addNicheBack(to: Sculptor, face: Face, back: Arch, out: number, rows: 1 | 2, segments: number): void {
  const wall: Skin = { layer: Layer.Star, glow: 0.95 };
  const width = back.half * 2;
  const doorHalf = rows === 2 ? width * 0.13 : width * 0.17;
  const first = back.middle - back.half;
  const places = rows === 2 ? [0.18, 0.5, 0.82] : [0.5];
  const floor = back.spring / rows;
  for (let row = 0; row < rows; row++) {
    const y0 = row * floor, tall = floor * (rows === 2 ? 0.82 : 0.62);
    let from = first;
    places.forEach((place, i) => {
      const end = i + 1 === places.length ? first + width : first + (width * (place + places[i + 1]!)) / 2;
      const door: Arch = { middle: first + place * width, half: doorHalf, spring: y0 + tall * 0.62, top: y0 + tall };
      addNiche(to, face, [from, y0, end, y0 + floor], door, wall, out, 0.8, row === 0 ? Layer.Door : Layer.Lattice, 6);
      from = end;
    });
  }
  // What is left below the curve.
  face.filled({ ...back }, back.spring, { layer: Layer.Arabesque, glow: 0.9 }, segments, out);
}

/** A piece of wall with a small arched niche. */
export function addNiche(
  to: Sculptor, face: Face, [s0, y0, s1, y1]: readonly [number, number, number, number], arch: Arch, wall: Skin, out: number, deep: number, inside: Layer, segments: number,
): void {
  // Where flowers cover the wall, its posts are made elsewhere.
  face.around(s0, wall === VINES ? arch.spring : y0, s1, y1, arch, wall, segments, out);
  const lit: Skin = { layer: Layer.Brick, tint: SHADE, glow: 1 };
  face.funnel(arch, out, arch, out - deep, y0, lit, lit, segments);
  face.filled(arch, y0, { layer: Layer.Brick, tint: SHADE, glow: 1 }, segments, out - deep);
  const { middle, half } = arch;
  const top = y0 + (arch.top - y0) * 0.62;
  face.rect(middle - half * 0.45, y0 + 0.05, middle + half * 0.45, top, { layer: inside, glow: 0.8, repeat: [1, 1] }, out - deep + 0.05);
  void to;
}

/** Two rows of arched niches, one for each cell of the students. */
export function addArcade(to: Sculptor, face: Face, s0: number, s1: number, height: number, columns: number, base: number): void {
  const width = (s1 - s0) / columns;
  const top = height - 0.9;
  face.rect(s0, 0, s1, base, MARBLE);
  const floor = (top - base) / 2;
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < columns; i++) {
      const left = s0 + i * width, y0 = base + row * floor;
      const arch: Arch = { middle: left + width / 2, half: width * 0.33, spring: y0 + floor * 0.52, top: y0 + floor * 0.86 };
      // Plain posts, and flowers on blue above the feet of the arch.
      face.rect(left, y0, arch.middle - arch.half, arch.spring, STAR);
      face.rect(arch.middle + arch.half, y0, left + width, arch.spring, STAR);
      addNiche(to, face, [left, y0, left + width, y0 + floor], arch, VINES, 0, 1.3, row === 0 ? Layer.Door : Layer.Lattice, 8);
    }
  }
  face.rect(s0, top, s1, height, WRITING);
}

/** A tower that narrows upwards and carries a crown of small vaults. */
export function addMinaret(to: Sculptor, x: number, z: number, radius: number, height: number): void {
  const top = height - 2.6;
  const at = (y: number): number => radius * (1.06 - 0.24 * (y / height));
  const shaft: Skin = { layer: Layer.Shaft };
  if (to.isFar) {
    to.turned(x, z, [[0, at(0)], [top, at(top), shaft], [height, radius * 1.2, { layer: Layer.Muqarnas }]], 6);
  } else {
    const band = (y0: number, y1: number, skin: Skin): Step[] => [[y0, at(y0), shaft], [y0, at(y0) + 0.07], [y1, at(y1) + 0.07, skin], [y1, at(y1)]];
    to.turned(
      x, z,
      [
        [0, at(0) + 0.22], [2.4, at(2.4) + 0.2, MARBLE], [2.5, at(2.5), MARBLE],
        ...band(5, 6.3, WRITING),
        [(top - 4) / 2 + 3, at(top / 2), shaft],
        ...band(top - 3.6, top - 2.1, WRITING),
        [top, at(top), shaft],
        [top + 0.7, at(top) + 0.12, BORDER],
        [top + 1.4, radius * 1.08, { layer: Layer.Muqarnas, repeat: [12, 1] }],
        [top + 2.1, radius * 1.32, { layer: Layer.Muqarnas, repeat: [12, 1] }],
        [height, radius * 1.36, BORDER],
        [height + 0.05, 0, ROOF],
      ],
      16,
    );
  }
  to.solidPost(x, z, radius * 1.1, height);
}

export interface Dome {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Top of the roof below, top of the drum and tip of the dome. */
  readonly from: number;
  readonly drum: number;
  readonly top: number;
  /** 0 for a smooth one. */
  readonly ribs: number;
  readonly drumSkin?: Skin;
  readonly skin?: Skin;
}

/** A drum and a dome that is a little wider than it, with a golden tip. */
export function addDome(to: Sculptor, d: Dome): void {
  const { radius: r, drum, top } = d;
  const skin: Skin = d.skin ?? (d.ribs > 0 ? { layer: Layer.Rib, glow: 0.3 } : { layer: Layer.DomeTiles, glow: 0.3 });
  const drumSkin: Skin = d.drumSkin ?? { layer: Layer.Drum, glow: 0.62 };
  const steps: Step[] = [[d.from, r * 0.93]];
  if (to.isFar) steps.push([drum, r * 0.93, drumSkin]);
  else {
    const belt = drum - Math.min(1.5, (drum - d.from) * 0.35);
    steps.push([belt, r * 0.93, drumSkin], [belt, r * 0.95, drumSkin], [drum, r * 0.95, { ...WRITING, glow: 0.5 }]);
  }
  const rows = to.isFar ? 3 : 9;
  const rise = top - drum;
  for (let i = 0; i <= rows; i++) {
    // Bulges just above the drum, then closes in a point.
    const t = i / rows, turn = (t * Math.PI) / 2;
    const y = drum + rise * (0.9 * Math.sin(turn) + 0.1 * t ** 3);
    const width = r * Math.cos(turn) ** 0.94 * (1 + 0.05 * Math.sin(Math.min(1, t * 2.2) * Math.PI));
    if (i === 0) steps.push([drum, r * 0.985, skin]);
    else steps.push([y, i === rows ? 0 : width, skin]);
  }
  to.turned(d.x, d.z, steps, to.isFar ? 8 : d.ribs > 0 ? d.ribs * 2 : 32, to.isFar ? 0 : d.ribs);
  if (to.isFar) return;
  const gold: Skin = { layer: Layer.Plain, tint: 0xd9a83a, glow: 0.4 };
  to.turned(d.x, d.z, [[top - 0.15, 0.1], [top + 0.35, 0.22, gold], [top + 0.7, 0.08, gold], [top + 1.5, 0, gold]], 6);
}

/** The slim corner towers with a small dome. */
export function addTurret(to: Sculptor, x: number, z: number, radius: number, height: number): void {
  const wall = height - radius * 1.9;
  const cap: Skin = { layer: Layer.DomeTiles, tint: to.isFar ? TURQUOISE : 0xffffff, glow: 0.45 };
  if (to.isFar) {
    to.turned(x, z, [[0, radius], [wall, radius * 0.95, { layer: Layer.Shaft }], [height, 0, { ...cap, tint: 0xffffff }]], 5);
  } else {
    to.turned(
      x, z,
      [
        [0, radius * 1.08], [1.6, radius * 1.06, MARBLE], [1.7, radius, MARBLE], [wall - 2.6, radius * 0.96, { layer: Layer.Shaft }],
        [wall - 0.5, radius * 0.94, { layer: Layer.Star }], [wall, radius * 1.12, BORDER], [wall + 0.12, radius * 1.02, BORDER],
        [wall + radius * 0.7, radius * 1.04, cap], [wall + radius * 1.35, radius * 0.66, cap], [height, 0, cap],
      ],
      16,
    );
  }
  to.solidPost(x, z, radius, height);
}

/**
 * The halls around a yard: outer walls, inner walls with painted arches, and the roof. They begin behind the `niche` of the
 * portal, given as the place of its back wall.
 */
export function addYard(
  to: Sculptor,
  outer: { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number },
  yard: { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number },
  height: number, niche: number,
): void {
  const wall: Skin = { ...DIAMONDS };
  const { x0, x1, z0, z1 } = outer;
  // The front is made by the model itself.
  for (const [ax, az, bx, bz] of [[x0, z0, x0, z1], [x0, z1, x1, z1], [x1, z1, x1, z0]] as const) {
    const face = to.wall(ax, az, bx, bz);
    if (to.isFar) {
      face.rect(0, 0, Infinity, height, wall);
      continue;
    }
    face.rect(0, 0, Infinity, 1.4, MARBLE);
    face.rect(0, 1.4, Infinity, height - 1, wall);
    face.rect(0, height - 1, Infinity, height, WRITING);
    // Blind panels with a window of stone lattice.
    const panels = Math.floor(face.length / 13);
    for (let i = 0; i < panels; i++) {
      const s = ((i + 0.5) * face.length) / panels;
      face.rect(s - 1.6, 1.4, s + 1.6, height * 0.62, { layer: Layer.Border, repeat: [4, 7] }, 0.04);
      face.rect(s - 1.2, 1.4, s + 1.2, height * 0.62 - 0.4, BRICK, 0.06);
      face.rect(s - 0.8, 2.6, s + 0.8, height * 0.62 - 1, { layer: Layer.Lattice, repeat: [1, 2] }, 0.08);
    }
  }
  const roof = (a: number, b: number, c: number, d: number): void => to.lid([a, c, a, d, b, d, b, c], height, ROOF);
  roof(x0, x1, niche, yard.z0);
  roof(x0, x1, yard.z1, z1);
  roof(x0, yard.x0, yard.z0, yard.z1);
  roof(yard.x1, x1, yard.z0, yard.z1);
  const inside: Skin = { layer: Layer.Star, glow: 0.4 };
  for (const [ax, az, bx, bz] of [
    [yard.x0, yard.z1, yard.x0, yard.z0], [yard.x1, yard.z0, yard.x1, yard.z1], [yard.x1, yard.z1, yard.x0, yard.z1], [yard.x0, yard.z0, yard.x1, yard.z0],
  ] as const) {
    to.wall(ax, az, bx, bz).rect(0, 0, Infinity, height, inside);
  }
  to.solidBox(x0, x1, niche, z1, 0, height);
}

/** The gate between a yard and one of its halls, higher than the roof. It looks into the yard. */
export function addInnerPortal(to: Sculptor, ax: number, az: number, bx: number, bz: number, height: number, thick: number): void {
  const face = to.wall(ax, az, bx, bz);
  if (to.isFar) {
    face.rect(0, 0, Infinity, height, STAR);
    to.wall(bx, bz, ax, az).rect(0, 0, Infinity, height, { ...BRICK, glow: 0.2 });
    return;
  }
  const w = face.length;
  const arch: Arch = { middle: w / 2, half: w * 0.3, spring: height * 0.45, top: height * 0.78 };
  const [s0, y0, s1, y1] = face.frame(0, 0, w, height, [[0.8, BORDER], [1.1, WRITING]], 0.1);
  face.around(s0, y0, s1, y1, arch, { layer: Layer.Arabesque }, 8, 0.1);
  face.funnel(arch, 0.1, arch, -1.6, 0, STAR, { layer: Layer.Muqarnas }, 8);
  face.filled(arch, 0, STAR, 8, -1.6);
  const p = (s: number, y: number, o: number): [number, number, number] => face.at(s, y, o);
  // Back, sides and top of the part above the roof.
  const from = height * 0.55;
  const plain: Skin = { ...BRICK, glow: 0.2 };
  to.patch([p(w, from, -thick), p(0, from, -thick), p(0, height, -thick), p(w, height, -thick)], plain);
  to.patch([p(0, from, -thick), p(0, from, 0.1), p(0, height, 0.1), p(0, height, -thick)], plain);
  to.patch([p(w, from, 0.1), p(w, from, -thick), p(w, height, -thick), p(w, height, 0.1)], plain);
  to.patch([p(0, height, 0.1), p(w, height, 0.1), p(w, height, -thick), p(0, height, -thick)], ROOF);
}
