import { Layer } from '../layers';
import type { Sculptor } from '../sculptor';
import { BORDER, BRICK, DIAMONDS, MARBLE, ROOF, addArcade, addDome, addInnerPortal, addPortal, addTurret, addYard } from './madrasa';

/** Outline from the map. The portal and the big dome have the size they show in photographs next to the walls. */
export function buildTillakori(to: Sculptor): void {
  const middle = 3.1, height = 13;
  // The gate is not quite in the middle of the front.
  shifted(to, middle, () =>
    addPortal(
      to,
      {
        half: 14.3, height: 27.4, depth: 16.7, niche: 8, nicheBack: 0.72, doors: 2,
        arch: { half: 7, spring: 12.4, top: 21 },
        bands: [[0.8, BORDER], [2.8, { layer: Layer.Panel }], [0.6, BORDER], [1.5, { layer: Layer.Drum, tint: 0xf4f4ff }]],
        spandrel: { layer: Layer.Arabesque },
      },
      -1.8,
    ),
  );
  const left = to.wall(34.6, 0, middle + 14.3, 0), right = to.wall(middle - 14.3, 0, -34.7, 0);
  for (const face of [left, right]) {
    if (to.isFar) face.rect(0, 0, Infinity, height, { layer: Layer.Panel, repeat: [4, 2] });
    else addArcade(to, face, 0, face.length, height, 4, 1);
  }
  // The front halls are higher than those around the yard.
  for (const [x0, x1] of [[-34.7, middle - 14.3], [middle + 14.3, 34.6]] as const) {
    to.wall(x0, 8, x1, 8).rect(0, 5, Infinity, height, { ...BRICK, glow: 0.2 });
    to.wall(x0, 0, x0, 8).rect(0, 0, Infinity, height, DIAMONDS);
    to.wall(x1, 8, x1, 0).rect(0, 0, Infinity, height, DIAMONDS);
    to.lid([x0, 0, x0, 8, x1, 8, x1, 0], height, ROOF);
    to.solidBox(x0, x1, 0, 8, 0, height);
  }
  for (const x of [-34.7, 34.6]) addTurret(to, x, 0, 1.75, 19);
  addYard(to, { x0: -34.7, x1: 34.6, z0: 1, z1: 71 }, { x0: -22.1, x1: 24.9, z0: 14.9, z1: 61.1 }, 9, 6.2);

  // The mosque under the big dome sticks out on the left.
  if (to.isFar) to.box(24, 42.7, 29, 46.7, 0, 15, { walls: DIAMONDS, lid: ROOF });
  else {
    to.box(24, 42.7, 29, 46.7, 0, 1.6, { walls: MARBLE, lid: ROOF });
    to.box(24, 42.7, 29, 46.7, 1.6, 15, { walls: DIAMONDS, lid: ROOF });
    addInnerPortal(to, 24, 31, 24, 44.6, 16.6, 2);
    addInnerPortal(to, 6, 61.1, -2.8, 61.1, 15, 1.7);
    addInnerPortal(to, -22.1, 42.5, -22.1, 33.7, 15, 1.7);
  }
  to.solidBox(24, 42.7, 29, 46.7, 0, 15);
  addDome(to, { x: 32.9, z: 37.9, radius: 7.6, from: 15, drum: 23.4, top: 34.6, ribs: 0 });
}

/** Runs `build` with the middle of the front moved along it. */
function shifted(to: Sculptor, x: number, build: () => void): void {
  to.shift(x);
  build();
  to.shift(-x);
}
