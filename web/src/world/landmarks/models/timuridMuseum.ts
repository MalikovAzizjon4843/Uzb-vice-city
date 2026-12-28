import { Layer } from '../layers';
import type { Arch, Sculptor, Skin } from '../sculptor';

/**
 * A round white museum: a terrace of dark granite with wide stairs, twenty columns under a heavy crown with battlements, and
 * a ribbed green dome. The circles are those of the map. Its heights there are too low for what photographs show, so they
 * come from the photographs.
 */
const SIDES = 20;
const CENTRE = 36.9;
const TERRACE = 36.9;
const CROWN = 32.3;
const COLUMNS = 29.4;
const WALL = 25.4;
const FLOOR = 3;
const EAVES = 11.2;
const CORNICE = 12.8;
const TOP = 15.2;
const DOME = 14;

const WHITE: Skin = { layer: Layer.Plain, tint: 0xf4f1e9 };
const PANELS: Skin = { layer: Layer.Concrete, tint: 0xfaf7f0 };
const GRANITE: Skin = { layer: Layer.Marble, tint: 0x6c7274, glow: 0.12 };
const STEP: Skin = { layer: Layer.Marble, tint: 0xa39c92, glow: 0.3 };
const STONE: Skin = { layer: Layer.Marble, tint: 0xffe6d8, glow: 0.6 };
const TEAL: Skin = { layer: Layer.Plain, tint: 0x2f6a6a, glow: 0.5 };
const ROOF: Skin = { layer: Layer.Plain, tint: 0xb4b0a8, glow: 0.04 };

/** Corner `i` of a ring with one side in the middle of the front. Goes over the front to the left, as walls do. */
const corner = (i: number, r: number): [number, number] => {
  const turn = ((0.5 - i) / SIDES) * Math.PI * 2;
  return [Math.sin(turn) * (r / Math.cos(Math.PI / SIDES)), CENTRE - Math.cos(turn) * (r / Math.cos(Math.PI / SIDES))];
};
const ring = (r: number): number[] => Array.from({ length: SIDES }, (_, i) => corner(i, r)).flat();

export function buildTimuridMuseum(to: Sculptor): void {
  for (let i = 0; i < SIDES; i++) {
    const wall = (r: number): ReturnType<Sculptor['wall']> => to.wall(...corner(i, r), ...corner(i + 1, r));
    /** A band that leans outwards, or a ceiling or floor when both heights are the same. */
    const lean = (r0: number, y0: number, r1: number, y1: number, skin: Skin): void => {
      const [a, b, c, d] = [corner(i, r0), corner(i + 1, r0), corner(i + 1, r1), corner(i, r1)];
      to.patch([[a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]]], skin);
    };
    wall(TERRACE).rect(0, 0, Infinity, FLOOR, GRANITE);
    if (to.isFar) {
      wall(WALL).rect(0, FLOOR, Infinity, EAVES, { layer: Layer.Girih, tint: 0xf0e4d8, repeat: [2, 1] });
      lean(WALL, EAVES, CROWN, CORNICE, WHITE);
      wall(CROWN).rect(0, CORNICE, Infinity, TOP, PANELS);
      continue;
    }
    addBay(wall(WALL), i);
    lean(WALL, EAVES, CROWN - 1.6, EAVES, { ...PANELS, glow: 0.75 });
    lean(CROWN - 1.6, EAVES, CROWN - 1.3, EAVES + 0.6, WHITE);
    lean(CROWN - 1.3, EAVES + 0.6, CROWN - 0.2, CORNICE, { layer: Layer.Stalactite, repeat: [7, 1] });
    lean(CROWN - 0.2, CORNICE, CROWN, CORNICE, WHITE);
    const parapet = wall(CROWN);
    parapet.rect(0, CORNICE, Infinity, TOP, PANELS);
    addBattlements(to, parapet);

    const [x, z] = corner(i, COLUMNS);
    const shaft: Skin = { ...WHITE, glow: 0.7 };
    to.turned(
      x, z,
      [
        [FLOOR, 0.75], [FLOOR + 0.35, 0.75, shaft], [FLOOR + 0.5, 0.45, shaft], [FLOOR + 1.1, 0.66, shaft], [FLOOR + 1.9, 0.44, shaft],
        [EAVES - 1.7, 0.38, shaft], [EAVES - 1.6, 0.52, shaft], [EAVES - 0.2, 0.8, { layer: Layer.Stalactite, repeat: [6, 1], glow: 0.7 }], [EAVES, 0.9, shaft],
      ],
      8,
    );
    to.solidPost(x, z, 0.6, EAVES);
  }
  to.lid(ring(TERRACE), FLOOR, STEP);
  to.lid(ring(CROWN), TOP - 0.6, ROOF);
  to.solid(ring(TERRACE), 0, FLOOR);
  to.solid(ring(WALL), FLOOR, TOP);
  to.solid(ring(CROWN), EAVES, TOP);

  const rows = to.isFar ? 3 : 9, foot = TOP + 2.6, top = 31;
  const shell: Skin = { layer: Layer.PlainRib, glow: 0.4 };
  to.turned(
    0, CENTRE,
    [
      [TOP - 0.6, DOME], [foot, DOME, WHITE],
      ...Array.from({ length: rows + 1 }, (_, i) => {
        const t = i / rows, turn = (t * Math.PI) / 2;
        return [foot + (top - foot) * (0.92 * Math.sin(turn) + 0.08 * t ** 3), i === rows ? 0 : (DOME - 0.4) * Math.cos(turn) ** 0.96, shell] as const;
      }),
    ],
    to.isFar ? 12 : 72, to.isFar ? 0 : 36,
  );
  if (to.isFar) return;
  const gold: Skin = { layer: Layer.Plain, tint: 0xc9a25a, glow: 0.6 };
  to.turned(0, CENTRE, [[top - 0.2, 0.25], [top + 0.5, 0.55, gold], [top + 1, 0.22, gold], [top + 1.5, 0.4, gold], [top + 2, 0.14, gold], [top + 4.2, 0, gold]], 8);
  addStairs(to);
  // The block with the service rooms behind.
  const back = { x0: -10.5, x1: 10.5, z0: CENTRE + 24, z1: CENTRE + 34.6 };
  to.box(back.x0, back.x1, back.z0, back.z1, FLOOR, EAVES - 0.6, { walls: { ...PANELS }, lid: ROOF });
  to.solidBox(back.x0, back.x1, back.z0, back.z1, FLOOR, EAVES);
}

/** A pointed window with a rim of marble and a line of teal, and below it a door in the bays at the front. */
function addBay(face: ReturnType<Sculptor['wall']>, i: number): void {
  const middle = face.length / 2, hasDoor = i <= 1 || i === SIDES - 1;
  const arch: Arch = { middle, half: 1.75, spring: FLOOR + 3.9, top: FLOOR + 6.4 };
  const line: Arch = { ...arch, half: 2, top: arch.top + 0.3 };
  const rim: Arch = { ...arch, half: 2.75, top: arch.top + 1.2 };
  const marble: Skin = { layer: Layer.Plain, tint: 0xf1ebe0, glow: 0.65 };
  face.around(0, FLOOR, face.length, EAVES, arch, STONE, 10);
  face.funnel(rim, 0.02, rim, 0.18, FLOOR, marble, marble, 10);
  face.funnel(rim, 0.18, line, 0.18, FLOOR, marble, marble, 10);
  face.funnel(line, 0.18, arch, 0.14, FLOOR, TEAL, TEAL, 10);
  face.funnel(arch, 0.14, arch, -0.5, FLOOR, marble, marble, 10);
  face.filled(arch, FLOOR, { layer: Layer.Girih, repeat: [1, 1], glow: 0.7 }, 10, -0.5);
  if (!hasDoor) return;
  face.rect(middle - 1.75, FLOOR, middle + 1.75, FLOOR + 2.8, marble, -0.3);
  face.rect(middle - 1.2, FLOOR, middle + 1.2, FLOOR + 2.4, { layer: Layer.Door, repeat: [2, 1], glow: 0.7 }, -0.25);
}

/** Small teeth on the edge, and a higher one with a dark cap at every corner. */
function addBattlements(to: Sculptor, face: ReturnType<Sculptor['wall']>): void {
  const teeth = 8, pitch = face.length / teeth;
  for (let k = 0; k < teeth; k++) {
    const s = (k + 0.5) * pitch;
    face.rect(s - pitch * 0.28, TOP, s + pitch * 0.28, TOP + 0.55, PANELS);
    const [a, b, y1] = [s - pitch * 0.28, s + pitch * 0.28, TOP + 0.55];
    to.patch([face.at(b, TOP, -0.3), face.at(a, TOP, -0.3), face.at(a, y1, -0.3), face.at(b, y1, -0.3)], WHITE);
    to.patch([face.at(a, y1, 0), face.at(b, y1, 0), face.at(b, y1, -0.3), face.at(a, y1, -0.3)], WHITE);
  }
  face.slab(-0.45, CORNICE, 0.45, TOP + 1, -0.5, 0.15, PANELS);
  face.slab(-0.5, TOP + 1, 0.5, TOP + 1.2, -0.55, 0.2, { ...WHITE, tint: 0x5a4a44 });
}

function addStairs(to: Sculptor): void {
  const half = 9.5, steps = 10, deep = 0.55, front = -4.6;
  for (let i = 0; i < steps; i++) {
    const y0 = (FLOOR * i) / steps, y1 = (FLOOR * (i + 1)) / steps, z = front + i * deep;
    const next = i + 1 === steps ? 2 : z + deep;
    to.patch([[half, y0, z], [-half, y0, z], [-half, y1, z], [half, y1, z]], { ...STEP, tint: 0x8a8378 });
    to.patch([[half, y1, z], [-half, y1, z], [-half, y1, next], [half, y1, next]], STEP);
  }
  for (const side of [-1, 1]) {
    const [x0, x1] = side < 0 ? [-half - 1.1, -half] : [half, half + 1.1];
    // A low wall that comes down with the steps.
    const end = 2, low = 0.9, high = FLOOR + 0.9;
    const cheek = (x: number, isRight: boolean): void => {
      const p = [[x, 0, end], [x, 0, front - 0.6], [x, low, front - 0.6], [x, high, end]] as const;
      to.patch(isRight ? p : [p[1], p[0], p[3], p[2]], GRANITE);
    };
    cheek(x1, true);
    cheek(x0, false);
    to.patch([[x1, 0, front - 0.6], [x0, 0, front - 0.6], [x0, low, front - 0.6], [x1, low, front - 0.6]], GRANITE);
    to.patch([[x1, low, front - 0.6], [x0, low, front - 0.6], [x0, high, end], [x1, high, end]], GRANITE);
  }
  to.solidBox(-half - 1.1, half + 1.1, front, 2, 0, FLOOR);
}

/** Bowls of granite one above the other, in a round pool. */
export function buildCascadeFountain(to: Sculptor): void {
  const water: Skin = { layer: Layer.Plain, tint: 0x6fb3c4, glow: 0.45 };
  const bowl = (y: number, r: number): void => {
    to.turned(0, 0, [[y, r * 0.25], [y + r * 0.22, r * 0.85, GRANITE], [y + r * 0.3, r, GRANITE], [y + r * 0.34, r, GRANITE], [y + r * 0.34, r * 0.9, STEP], [y + r * 0.31, 0, water]], sides);
  };
  const sides = to.isFar ? 6 : 20;
  to.turned(0, 0, [[0, 5.4], [0.9, 5.4, GRANITE], [0.9, 5, STEP], [0.75, 3, water], [1.7, 3, GRANITE], [1.7, 2.7, STEP], [1.6, 0.55, water], [2.4, 0.4, GRANITE]], sides);
  bowl(2.2, 2.1);
  if (!to.isFar) to.turned(0, 0, [[2.8, 0.35], [3.8, 0.28, GRANITE]], 10);
  bowl(3.7, 1.2);
  to.solidPost(0, 0, 5.3, 1);
  to.solidPost(0, 0, 2.8, 4);
}
