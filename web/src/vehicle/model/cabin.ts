import type { BufferGeometry } from 'three';
import { clamp, mix, steps, union } from './curve';
import type { Detail } from './detail';
import type { Hull } from './hull';
import type { CarLook } from './look';
import type { Finish, Point } from './parts';
import { DARK_GLASS, GLOSS, PAINT, Skin } from './parts';

const FRONT = 0, FRONT_CORNER = 1, SIDE = 2, REAR_CORNER = 3, REAR = 4;
/** Width of the black frame around the glass, metres. */
const FRAME = 0.022;

/** The part of a car above the waist, as a function like Hull: `s` counts the sections of its outline, `t` the height. */
export class Cabin {
  readonly look: CarLook;
  readonly #base: number;
  readonly #rail: number;

  constructor(hull: Hull) {
    this.look = hull.look;
    this.#base = this.look.shape.shoulder - 0.04;
    this.#rail = this.look.shape.roof - 0.055;
  }

  /** Extent at a height: `t` is 0 at the waist and 1 where the roof begins. */
  at(t: number): { readonly y: number; readonly w: number; readonly front: number; readonly rear: number } {
    const { shape, cabin } = this.look;
    const [frontFoot, frontTop, rearTop, rearFoot] = shape.cabin;
    const bulge = Math.sin(Math.PI * clamp(t, 0, 1));
    return {
      y: mix(this.#base, this.#rail, t),
      w: shape.halfWidth - 0.075 - cabin.lean * t ** 1.25 + 0.012 * bulge,
      front: mix(frontFoot, frontTop, t) + 0.035 * bulge,
      rear: mix(rearFoot, rearTop, t) - 0.03 * bulge,
    };
  }

  /** On the right side. */
  point(s: number, t: number, lift = 0): Point {
    const { cabin } = this.look;
    const { y, w, front, rear } = this.at(t);
    const section = Math.min(REAR, Math.floor(s));
    const p = s - section;
    const end = section < SIDE ? 0 : 1;
    const corner = cabin.corner[end]!, along = corner * 1.6, bow = cabin.bow[end]!;
    const inner = w - corner;
    let x = w, f = 0;
    if (section === FRONT || section === REAR) {
      x = inner * (section === FRONT ? p : 1 - p);
      f = section === FRONT ? front : rear;
    } else if (section === SIDE) {
      f = mix(front - bow - along, rear + bow + along, p);
    } else {
      const a = ((section === FRONT_CORNER ? p : 1 - p) * Math.PI) / 2;
      x = inner + corner * Math.sin(a);
      f = section === FRONT_CORNER ? front - along + along * Math.cos(a) : rear + along - along * Math.cos(a);
    }
    if (section !== SIDE) f += (end === 0 ? -1 : 1) * bow * (x / w) ** 2;
    const sideways = clamp((x - inner) / corner, 0, 1);
    const ahead = 1 - sideways;
    return [x + lift * sideways, y, -(f + lift * ahead * (end === 0 ? 1 : -1))];
  }

  /** Metres inside the outline at the waist, negative outside. */
  inside(x: number, f: number): number {
    const { w, front, rear } = this.at(0);
    const { bow } = this.look.cabin;
    const curved = (Math.abs(x) / w) ** 2;
    return Math.min(w - Math.abs(x), front - bow[0] * curved - f, f - rear - bow[1] * curved);
  }

  /** From the rail (0) to the middle of the roof (1). */
  roof(s: number, k: number): Point {
    const [x, y, z] = this.point(s, 1);
    const { w, front, rear } = this.at(1);
    const middle = (front + rear) / 2;
    const reach = Math.max(0, (front - rear) / 2 - w * 0.75);
    const f = mix(-z, clamp(-z, middle - reach, middle + reach), k);
    return [x * (1 - k), y + 0.055 * (1 - (1 - k) ** 3.2) ** (1 / 3.2), -f];
  }
}

interface Column {
  readonly s: number;
  readonly kind: 'glass' | 'frame' | 'paint' | 'pillar';
}

/** `glass` holds the windows when they are clear. Otherwise they are dark and among the parts. */
export function cabinParts(cabin: Cabin, detail: Detail): { parts: BufferGeometry[]; glass: BufferGeometry[] } {
  const { look } = cabin;
  const { windows, glass: sideGlass, rearGlass = sideGlass, roofPaint } = look.cabin;
  const skins = { glass: new Skin(), frame: new Skin(), paint: new Skin(), pillar: new Skin() };
  const fine = detail.level === 2;
  const { front, rear, w } = cabin.at(0.5);
  const sideLength = front - rear;
  const frame = detail.level > 0 ? FRAME : 0;

  const columnsOf = (from: number, to: number, kind: Column['kind'], count: number): Column[] =>
    steps(from, to, count).slice(0, -1).map((s) => ({ s, kind }));
  const inset = frame / sideLength;
  const cornerCount = fine ? 5 : detail.level === 1 ? 2 : 1;
  const columns: Column[] = [];
  const screen = 1 - frame / w;
  columns.push(...columnsOf(FRONT, FRONT + screen, 'glass', fine ? 8 : detail.level === 1 ? 3 : 1));
  if (frame > 0) columns.push(...columnsOf(FRONT + screen, FRONT_CORNER, 'frame', 1));
  columns.push(...columnsOf(FRONT_CORNER, SIDE, 'paint', cornerCount));
  let at = 0;
  // Far away the pillars between the doors are too thin to see.
  const panes = detail.level > 0 ? windows : [[windows[0]![0], windows.at(-1)![1]] as const];
  panes.forEach(([from, to], i) => {
    if (from > at) columns.push(...columnsOf(SIDE + at, SIDE + from, i === 0 ? 'paint' : 'pillar', 1));
    if (frame > 0) columns.push(...columnsOf(SIDE + from, SIDE + from + inset, 'frame', 1));
    columns.push(...columnsOf(SIDE + from + inset, SIDE + to - inset, 'glass', fine ? 5 : detail.level === 1 ? 2 : 1));
    if (frame > 0) columns.push(...columnsOf(SIDE + to - inset, SIDE + to, 'frame', 1));
    at = to;
  });
  columns.push(...columnsOf(SIDE + at, REAR_CORNER, 'paint', fine ? 2 : 1), ...columnsOf(REAR_CORNER, REAR, 'paint', cornerCount));
  if (frame > 0) columns.push(...columnsOf(REAR, REAR + frame / w, 'frame', 1));
  columns.push(...columnsOf(REAR + frame / w, REAR + 1, 'glass', fine ? 8 : detail.level === 1 ? 3 : 1), { s: REAR + 1, kind: 'glass' });

  const { shape } = look;
  const edge = frame / (shape.roof - shape.shoulder);
  const levels = ([low, high]: readonly [number, number]): number[] => [low - edge, low, high, high + edge];
  const rows = union(0.012, [0, 1], levels(sideGlass), detail.level > 0 ? levels(rearGlass) : [], fine ? steps(0, 1, 8) : []);
  for (let j = 0; j + 1 < rows.length; j++) {
    const middle = (rows[j]! + rows[j + 1]!) / 2;
    for (let i = 0; i + 1 < columns.length; i++) {
      const { s, kind: column } = columns[i]!;
      const [low, high] = s >= REAR_CORNER ? rearGlass : sideGlass;
      const isInside = middle > low && middle < high;
      const isNear = middle > low - edge && middle < high + edge;
      let kind = column;
      if (column === 'glass' || column === 'frame') kind = isNear ? (isInside ? column : 'frame') : s < FRONT_CORNER && middle < low ? 'frame' : 'paint';
      else if (column === 'pillar' && !isNear) kind = 'paint';
      if (frame === 0 && kind === 'frame') kind = 'paint';
      const corner = (a: number, b: number): Point => cabin.point(Math.min(columns[a]!.s, REAR + 1 - 1e-9), rows[b]!, kind === 'glass' && fine ? -0.006 : 0);
      skins[kind].quad(corner(i + 1, j), corner(i, j), corner(i, j + 1), corner(i + 1, j + 1));
    }
  }

  const roof = new Skin();
  const k = fine ? [0, 0.015, 0.05, 0.12, 0.25, 0.45, 0.7, 1] : detail.level === 1 ? [0, 0.08, 0.4, 1] : [0, 1];
  roof.grid(columns.length - 1, k.length - 1, (i, j) => cabin.roof(Math.min(columns[i]!.s, REAR + 1 - 1e-9), k[j]!));
  const top: Finish = roofPaint ? PAINT : GLOSS;
  const clear = fine ? skins.glass.mirror().finish(DARK_GLASS, 1.2) : [];
  return {
    parts: [
      ...skins.paint.mirror().finish(PAINT, 0.8),
      ...skins.frame.mirror().finish(GLOSS, 0.8),
      ...skins.pillar.mirror().finish(GLOSS, 0.8),
      ...roof.mirror().finish(top, 0.8),
      ...(fine ? [] : skins.glass.mirror().finish(DARK_GLASS, 1.2)),
    ],
    glass: clear,
  };
}
