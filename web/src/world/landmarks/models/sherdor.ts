import { Layer } from '../layers';
import type { Sculptor } from '../sculptor';
import { BORDER, WRITING, addDome, addInnerPortal, addMinaret, addPortal, addTurret, addYard } from './madrasa';
import { addWings } from './ulugbek';

/** Outline from the map. Heights of walls and towers too; the ribbed domes are as high as in the photographs. */
export function buildSherdor(to: Sculptor): void {
  addPortal(
    to,
    {
      half: 14.6, height: 32, depth: 12, niche: 7.6, nicheBack: 0.66, doors: 1,
      arch: { half: 7.4, spring: 13.4, top: 24.4 },
      bands: [[0.9, BORDER], [2.2, { layer: Layer.Panel }], [1.6, WRITING], [0.8, BORDER]],
      spandrel: { layer: Layer.Arabesque },
    },
    -3.1,
  );
  if (!to.isFar) {
    // A big cat with the sun on its back on either side of the arch, both walking to the middle.
    const face = to.wall(14.6, -3.1, -14.6, -3.1);
    const cat = { layer: Layer.CatAndSun, glow: 0.8 } as const;
    face.rect(5.6, 22.5, 10.6, 26.4, { ...cat, repeat: [1, 1] }, 0.03);
    face.rect(18.6, 22.5, 23.6, 26.4, { ...cat, repeat: [-1, 1] }, 0.03);
  }
  addWings(to, 14.6, 28.6, 15, 9);
  for (const side of [-1, 1]) {
    addMinaret(to, side * 28.7, 0, 1.5, 31);
    addTurret(to, side * 28.8, 67, 1.4, 14.5);
    addDome(to, { x: side < 0 ? -22.3 : 21.3, z: 4.5, radius: 4.75, from: 15, drum: 20.6, top: 28.4, ribs: 40 });
  }
  addYard(to, { x0: -28.6, x1: 28.6, z0: 0.6, z1: 66.8 }, { x0: -19.3, x1: 19.6, z0: 18.3, z1: 56.2 }, 12, 4.5);
  addInnerPortal(to, 7.3, 56.2, -7.1, 56.2, 15.5, 1.8);
  if (!to.isFar) {
    addInnerPortal(to, -19.3, 43.4, -19.3, 31, 15, 1.7);
    addInnerPortal(to, 19.6, 31, 19.6, 43.4, 15, 1.7);
  }
}
