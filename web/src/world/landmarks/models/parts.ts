import type { Sculptor, Skin } from '../sculptor';

/** What several buildings use. */

export interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/** Leaning bands around a rectangle: `out0` metres outside it at y0 and `out1` at y1. For the edges of roofs. */
export function addSkirt(to: Sculptor, { x0, x1, z0, z1 }: Rect, y0: number, out0: number, y1: number, out1: number, skin: Skin): void {
  const ring = (o: number): [number, number][] => [[x1 + o, z0 - o], [x0 - o, z0 - o], [x0 - o, z1 + o], [x1 + o, z1 + o]];
  const low = ring(out0), high = ring(out1);
  for (let i = 0; i < 4; i++) {
    const [ax, az] = low[i]!, [bx, bz] = low[(i + 1) % 4]!, [cx, cz] = high[(i + 1) % 4]!, [dx, dz] = high[i]!;
    to.patch([[ax, y0, az], [bx, y0, bz], [cx, y1, cz], [dx, y1, dz]], skin);
  }
}

/** The four sides of a rectangle as walls, starting with the front. */
export function sidesOf(to: Sculptor, { x0, x1, z0, z1 }: Rect): ReturnType<Sculptor['wall']>[] {
  return [to.wall(x1, z0, x0, z0), to.wall(x0, z0, x0, z1), to.wall(x0, z1, x1, z1), to.wall(x1, z1, x1, z0)];
}
