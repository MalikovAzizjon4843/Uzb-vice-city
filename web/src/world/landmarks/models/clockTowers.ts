import { Layer } from '../layers';
import type { Arch, Face, Sculptor, Skin } from '../sculptor';
import { addSkirt, sidesOf } from './parts';

/**
 * Two clock towers of brick, each at the end of a small hall. The outline is that of the map. The tower is as high as it
 * looks in photographs next to its own width (30 m).
 */
const HALF = 2.3;
const HEIGHT = 30;
const HALL = 8;
const HALL_HALF = 6.3;
const LENGTH = 20.5;
/** The tower stands a little before the hall. */
const TOWER = { x0: -HALF, x1: HALF, z0: -0.6, z1: 4 } as const;

const BRICK: Skin = { layer: Layer.Brick, tint: 0xcfcdc6 };
const WHITE: Skin = { layer: Layer.Plain, tint: 0xf4f0e6 };
const VAULTS: Skin = { layer: Layer.Stalactite, glow: 0.7 };
const ROOF: Skin = { layer: Layer.Plain, tint: 0x9c8f80, glow: 0.04 };

export function buildClockTower(to: Sculptor): void {
  addTower(to);
  addHall(to);
  addWing(to, [-13.4, 0, -13.4, 5.4, -HALL_HALF, 5.4, -HALL_HALF, 0]);
}

/** Built sixty years later, as a mirror of the first. */
export function buildClockTowerTwin(to: Sculptor): void {
  addTower(to);
  addHall(to);
  addWing(to, [18.2, -11.2, 3.7, -5, 6.3, 0, 20.4, -6]);
}

function addTower(to: Sculptor): void {
  const faces = sidesOf(to, TOWER);
  const shaft = 21.8;
  faces.forEach((face, i) => {
    const middle = HALF;
    if (to.isFar) face.rect(0, 0, Infinity, shaft, BRICK);
    else if (i % 2 === 1) {
      face.rect(0, 0, Infinity, shaft, BRICK);
      face.rect(middle - 0.22, 14.6, middle + 0.22, 16.4, { layer: Layer.Relief, repeat: [0.4, 1.5] }, 0.05);
    } else addLattice(face, shaft);
    face.rect(middle - 1.3, 18.4, middle + 1.3, 21, { layer: Layer.Clock, repeat: [1, 1], glow: 0.95 }, 0.08);
  });
  addSkirt(to, TOWER, shaft, 0.05, shaft + 1.1, 0.7, VAULTS);
  addSkirt(to, TOWER, shaft + 1.1, 0.75, shaft + 1.5, 0.75, WHITE);
  const deck = shaft + 1.5, beam = HEIGHT - 3;
  to.lid([-HALF - 0.75, -1.35, -HALF - 0.75, 4.75, HALF + 0.75, 4.75, HALF + 0.75, -1.35], deck, ROOF);
  if (to.isFar) to.box(-HALF, HALF, TOWER.z0, TOWER.z1, deck, beam, { walls: { layer: Layer.Lattice, tint: 0xd8d0c4 }, lid: ROOF });
  else addBelfry(to, deck, beam);
  addSkirt(to, TOWER, beam, 0.1, HEIGHT - 2.2, 0.15, WHITE);
  addSkirt(to, TOWER, HEIGHT - 2.2, 0.15, HEIGHT - 0.4, 1.1, VAULTS);
  addSkirt(to, TOWER, HEIGHT - 0.4, 1.2, HEIGHT, 1.2, WHITE);
  to.lid([-HALF - 1.2, -1.8, -HALF - 1.2, 5.2, HALF + 1.2, 5.2, HALF + 1.2, -1.8], HEIGHT, ROOF);
  to.solidBox(TOWER.x0, TOWER.x1, TOWER.z0, TOWER.z1, 0, HEIGHT);
}

/** A tall narrow arch with a lattice, and a round coat of arms below it on the front. */
function addLattice(face: Face, top: number): void {
  const arch: Arch = { middle: HALF, half: 0.62, spring: 15.2, top: 16.8 };
  const rim: Arch = { middle: HALF, half: 0.92, spring: 15.3, top: 17.3 };
  const y0 = 9.2;
  face.rect(0, 0, Infinity, y0, BRICK);
  face.around(0, y0, face.length, top, arch, BRICK, 8);
  face.funnel(rim, 0.02, rim, 0.14, y0, WHITE, WHITE, 8);
  face.funnel(rim, 0.14, arch, 0.14, y0, WHITE, WHITE, 8);
  face.funnel(arch, 0.14, arch, -0.35, y0, WHITE, WHITE, 8);
  face.filled(arch, y0, { layer: Layer.Lattice, repeat: [1, 6], glow: 0.7 }, 8, -0.35);
  face.slab(HALF - 1.1, y0 - 0.3, HALF + 1.1, y0, 0, 0.25, WHITE);
}

/** Open arches on slim columns around the bells. */
function addBelfry(to: Sculptor, y0: number, y1: number): void {
  const bays = 3, inside: Skin = { ...WHITE, glow: 0.95 };
  for (const face of sidesOf(to, TOWER)) {
    const pitch = face.length / bays;
    for (let i = 0; i < bays; i++) {
      const arch: Arch = { middle: (i + 0.5) * pitch, half: pitch * 0.36, spring: y1 - 1.1, top: y1 - 0.35 };
      face.around(i * pitch, y1 - 1.1, (i + 1) * pitch, y1, arch, inside, 6);
      face.funnel(arch, 0, arch, -0.35, y1 - 1.1, inside, inside, 6);
    }
    for (let i = 0; i < bays; i++) {
      const [x, , z] = face.at(i * pitch, 0, -0.18);
      const post: Skin = { ...WHITE, glow: 0.85 };
      to.turned(x, z, [[y0, 0.3], [y0 + 0.4, 0.3, post], [y0 + 0.5, 0.17, post], [y1 - 1.7, 0.16, post], [y1 - 1.05, 0.34, post]], 6);
    }
  }
  // The ceiling, and the bells below it.
  to.patch([[TOWER.x0, y1, TOWER.z0], [TOWER.x1, y1, TOWER.z0], [TOWER.x1, y1, TOWER.z1], [TOWER.x0, y1, TOWER.z1]], inside);
  const bronze: Skin = { layer: Layer.Plain, tint: 0x9a7436, glow: 0.8 };
  to.turned(0, 1.7, [[y0 + 1.6, 0.7], [y0 + 1.8, 0.55, bronze], [y0 + 2.6, 0.4, bronze], [y0 + 2.9, 0, bronze]], 10);
}

function addHall(to: Sculptor): void {
  const rect = { x0: -HALL_HALF, x1: HALL_HALF, z0: 0, z1: LENGTH };
  const faces = sidesOf(to, rect);
  faces.forEach((face, i) => {
    if (to.isFar || i === 0) face.rect(0, 0, Infinity, HALL, BRICK);
    else if (i === 2) addOpenings(face, [face.length / 2], 1.7, 5, 0);
    else addOpenings(face, [0.3, 0.5, 0.7].map((t) => t * face.length), 1.05, 5.2, 0.9);
    if (to.isFar) return;
    face.slab(0, 6.2, face.length, 6.6, 0, 0.2, WHITE);
    face.slab(0, HALL - 0.2, face.length, HALL + 0.1, -0.4, 0.25, WHITE);
  });
  to.lid([rect.x0, rect.z0, rect.x0, rect.z1, rect.x1, rect.z1, rect.x1, rect.z0], HALL, ROOF);
  to.solidBox(rect.x0, rect.x1, rect.z0, rect.z1, 0, HALL);
}

/** Pointed windows with white rims, or a door when they begin at the ground. */
function addOpenings(face: Face, places: readonly number[], half: number, top: number, y0: number): void {
  face.rect(0, 0, Infinity, y0, BRICK);
  let from = 0;
  places.forEach((middle, i) => {
    const end = i + 1 === places.length ? face.length : (middle + places[i + 1]!) / 2;
    const arch: Arch = { middle, half, spring: y0 + (top - y0) * 0.6, top };
    const rim: Arch = { middle, half: half + 0.35, spring: arch.spring + 0.1, top: top + 0.5 };
    face.around(from, y0, end, HALL, arch, BRICK, 8);
    face.funnel(rim, 0.02, rim, 0.16, y0, WHITE, WHITE, 8);
    face.funnel(rim, 0.16, arch, 0.16, y0, WHITE, WHITE, 8);
    face.funnel(arch, 0.16, arch, -0.3, y0, WHITE, WHITE, 8);
    face.filled(arch, y0, { layer: Layer.Lattice, repeat: [half, 3], glow: 0.7 }, 8, -0.3);
    if (y0 === 0) face.rect(middle - half, 0, middle + half, arch.spring, { layer: Layer.Door, repeat: [2, 1], glow: 0.6 }, -0.25);
    else face.rect(middle - half, y0, middle + half, arch.spring, { layer: Layer.Glazing, repeat: [1, 0.3] }, -0.25);
    from = end;
  });
}

function addWing(to: Sculptor, ring: readonly number[]): void {
  const height = 4.2, n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const a = i, b = (i + 1) % n;
    const face = to.wall(ring[a * 2]!, ring[a * 2 + 1]!, ring[b * 2]!, ring[b * 2 + 1]!);
    face.rect(0, 0, Infinity, height, BRICK);
    if (!to.isFar) face.slab(0, height - 0.3, face.length, height + 0.1, -0.3, 0.12, WHITE);
  }
  to.lid(ring, height, ROOF);
  to.solid(ring, 0, height);
}
