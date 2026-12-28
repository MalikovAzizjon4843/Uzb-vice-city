import { Layer } from '../layers';
import type { Sculptor, Skin } from '../sculptor';
import {
  BORDER, BRICK, DIAMONDS, MARBLE, ROOF, WRITING, addDome, addInnerPortal, addMinaret, addNiche, addPortal, addYard,
} from './madrasa';

/** Outline and heights of walls, domes and towers are those of the map. The domes at the back of the photographs are of bare brick. */
export function buildUlugbek(to: Sculptor): void {
  addPortal(
    to,
    {
      half: 14.7, height: 31.5, depth: 11, niche: 7.4, nicheBack: 0.66, doors: 1,
      arch: { half: 7.6, spring: 13.6, top: 25 },
      bands: [[1, BORDER], [2.4, { layer: Layer.Star }], [1.7, WRITING], [0.7, BORDER]],
      spandrel: { layer: Layer.Star, tint: 0xe6ecff },
    },
    -3.1,
  );
  addWings(to, 14.7, 27.4, 15);
  for (const side of [-1, 1]) {
    addMinaret(to, side * 27.4, 0, 1.68, 33);
    addMinaret(to, side * 27.2, 82.3, 1.68, 33);
  }
  addYard(to, { x0: -27.6, x1: 27.4, z0: 0.6, z1: 82 }, { x0: -17.3, x1: 16.8, z0: 21.5, z1: 53.4 }, 12, 4.3);
  addInnerPortal(to, 7, 53.4, -7.2, 53.4, 17, 2);
  addInnerPortal(to, -7.2, 21.5, 7, 21.5, 17, 2);
  if (!to.isFar) {
    addInnerPortal(to, -17.3, 44.7, -17.3, 30.3, 18.5, 2);
    addInnerPortal(to, 16.8, 30.3, 16.8, 44.7, 18.5, 2);
  }
  const brick: Skin = { ...BRICK, tint: 0xd2c6b4, glow: 0.25 };
  for (const x of [-21.3, 21.1]) addDome(to, { x, z: 5.8, radius: 5, from: 15, drum: 17, top: 21, ribs: 0, skin: brick, drumSkin: brick });
}

/** The walls between the portal and the corner towers, with one tall niche each. */
export function addWings(to: Sculptor, from: number, end: number, height: number, depth = 11): void {
  for (const side of [-1, 1]) {
    const ax = side < 0 ? -from : end, bx = side < 0 ? -end : from;
    const face = to.wall(ax, 0, bx, 0);
    const w = face.length;
    if (to.isFar) face.rect(0, 0, w, height, DIAMONDS);
    else {
      face.rect(0, 0, w, 1.9, MARBLE);
      face.rect(0, height - 1.3, w, height, WRITING);
      face.rect(0, height - 2, w, height - 1.3, BORDER);
      addNiche(
        to, face, [0, 1.9, w, height - 2], { middle: w / 2, half: 1.7, spring: 5.8, top: 8.4 }, DIAMONDS, 0, 0.9, Layer.Lattice, 10,
      );
    }
    const [x0, x1] = [Math.min(ax, bx), Math.max(ax, bx)];
    // Higher than the halls behind, so it has a back and ends of its own.
    const plain: Skin = { ...BRICK, glow: 0.2 };
    to.wall(x0, depth, x1, depth).rect(0, height * 0.6, Infinity, height, plain);
    to.wall(x0, 0, x0, depth).rect(0, 0, Infinity, height, DIAMONDS);
    to.wall(x1, depth, x1, 0).rect(0, 0, Infinity, height, DIAMONDS);
    to.lid([x0, 0, x0, depth, x1, depth, x1, 0], height, ROOF);
    to.solidBox(x0, x1, 0, depth, 0, height);
  }
}
