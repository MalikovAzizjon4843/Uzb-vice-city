import type { BufferGeometry } from 'three';
import { BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PropKind } from './build/payload';
import { FENCE_LENGTH, LAMP_ARM } from './build/streetside';

/** Low-poly models made in code. Each is one geometry, so all copies in the city are one draw call. */

const STEEL = 0x6b7075;
const DARK = 0x2c2f33;
const BARK = 0x6a5238;
const LEAF = 0x5e7440;
const LEAF_LIGHT = 0x6f844a;
const CONCRETE = 0xb5b0a6;

function paint(geometry: BufferGeometry, color: number, x: number, y: number, z: number, glows = false): BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  g.translate(x, y, z);
  const count = g.getAttribute('position').count;
  const rgba = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) rgba.set([(color >> 16) & 255, (color >> 8) & 255, color & 255, glows ? 0 : 255], i * 4);
  g.setAttribute('color', new BufferAttribute(rgba, 4, true));
  return g;
}

const box = (w: number, h: number, d: number): BufferGeometry => new BoxGeometry(w, h, d);
const pole = (r: number, h: number): BufferGeometry => new CylinderGeometry(r * 0.75, r, h, 6, 1, true);

function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error('Prop parts have different attributes');
  return merged;
}

/** Boxes that nobody looks at from below or from the end have fewer sides. */
function openBox(w: number, h: number, d: number, leaveOut: readonly ('x' | 'top' | 'bottom')[]): BufferGeometry {
  const g = new BoxGeometry(w, h, d).toNonIndexed();
  // Sides come in the order +x, -x, +y, -y, +z, -z, two triangles each.
  const skip = new Set(leaveOut.flatMap((side) => (side === 'x' ? [0, 1] : side === 'top' ? [2] : [3])));
  const out = new BoxGeometry().toNonIndexed();
  for (const name of ['position', 'normal', 'uv']) {
    const from = g.getAttribute(name), size = from.itemSize;
    const kept = [...from.array].filter((_, i) => !skip.has(Math.floor(i / size / 6)));
    out.setAttribute(name, new BufferAttribute(new Float32Array(kept), size));
  }
  g.dispose();
  return out;
}

/** A crown of leaves: an uneven ball, lit from above and dark below, where the sky does not reach. */
function crown(detail: number, x: number, y: number, z: number, w: number, h: number, color: number, seed: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // The same for all copies of a corner.
    const bump = 1 + 0.16 * Math.sin(v.x * 5.1 + seed) * Math.cos(v.y * 4.3 + seed * 2) + 0.1 * Math.sin(v.z * 7.7 + seed * 3);
    p.setXYZ(i, v.x * bump * w, v.y * bump * h, v.z * bump * w);
  }
  g.computeVertexNormals();
  // Half way between facets and a smooth ball: leaves, not a stone.
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) {
    v.set(p.getX(i) / w, p.getY(i) / h, p.getZ(i) / w).normalize().multiplyScalar(1.6);
    v.add(new Vector3().fromBufferAttribute(n, i)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return leaves(g, color, x, y, z, h);
}

/** Alpha of about half tells the shader that a tree may have its own shade of green. */
function leaves(geometry: BufferGeometry, color: number, x: number, y: number, z: number, h: number): BufferGeometry {
  const g = paint(geometry, color, x, y, z);
  const rgba = g.getAttribute('color'), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const shade = 0.78 + 0.3 * Math.min(1, Math.max(0, (p.getY(i) - y) / (2 * h) + 0.5));
    rgba.setXYZW(i, Math.min(1, rgba.getX(i) * shade), Math.min(1, rgba.getY(i) * shade), rgba.getZ(i) * shade * 0.95, 0.5);
  }
  return g;
}

const trunk = (bottom: number, top: number, h: number, sides: number, color: number): BufferGeometry =>
  paint(new CylinderGeometry(top, bottom, h, sides, 1, true), color, 0, h / 2, 0);
/** One storey of a spruce. */
const skirt = (r: number, h: number, y: number, sides: number, color: number): BufferGeometry =>
  leaves(new ConeGeometry(r, h, sides, 1, true), color, 0, y + h / 2, 0, h);

const PLANE_BARK = 0xb3a88f;
const PLANE_LEAF = 0x6d8248;
const SPRUCE_LEAF = 0x3f6350;
const POPLAR_LEAF = 0x5d7844;

export interface PropModel {
  /** From detailed to simple. */
  readonly tiers: readonly BufferGeometry[];
  /** How far each of them is shown, metres. Beyond the last one there is nothing. */
  readonly reaches: readonly number[];
  readonly casts: readonly boolean[];
}

export interface PropGeometries {
  readonly of: Readonly<Record<PropKind, PropModel>>;
  dispose(): void;
}

const tree = (near: BufferGeometry[], middle: BufferGeometry[], far: BufferGeometry[]): PropModel => ({
  tiers: [merge(near), merge(middle), merge(far)], reaches: [38, 190, 900], casts: [true, true, false],
});
const thing = (parts: BufferGeometry[], reach: number): PropModel => ({ tiers: [merge(parts)], reaches: [reach], casts: [true] });

/** Front of every model faces -Z. */
export function createPropGeometries(): PropGeometries {
  const of: Record<PropKind, PropModel> = {
    [PropKind.Tree]: tree(
      [
        trunk(0.2, 0.13, 2.6, 6, BARK), crown(2, 0, 4.1, 0, 2.1, 1.75, LEAF, 1), crown(1, 1.1, 4.9, 0.5, 1.3, 1.1, LEAF_LIGHT, 2),
        crown(1, -0.9, 4.7, -0.8, 1.25, 1.05, LEAF_LIGHT, 3),
      ],
      [trunk(0.2, 0.13, 2.6, 3, BARK), crown(1, 0, 4.3, 0, 2.3, 1.9, LEAF, 1)],
      [trunk(0.22, 0.18, 3, 3, BARK), crown(0, 0, 4.4, 0, 2.3, 1.9, LEAF, 1)],
    ),
    [PropKind.Plane]: tree(
      [
        trunk(0.42, 0.26, 4.6, 7, PLANE_BARK), crown(2, 0, 7.4, 0, 3.5, 2.6, PLANE_LEAF, 4), crown(1, 2, 8.6, 1.1, 2.1, 1.7, PLANE_LEAF, 5),
        crown(1, -1.9, 8.2, -1.2, 2.2, 1.8, 0x75894a, 6), crown(1, 0.2, 9.9, -0.4, 2, 1.5, 0x7d9050, 7), crown(1, -0.4, 5.9, 2, 1.7, 1.1, 0x61763f, 8),
      ],
      [trunk(0.42, 0.26, 4.8, 4, PLANE_BARK), crown(1, 0.3, 7.2, 0.2, 3.7, 2.4, PLANE_LEAF, 4), crown(0, -0.3, 9.1, -0.3, 2.8, 2, 0x788c4c, 6)],
      [trunk(0.42, 0.3, 5, 3, PLANE_BARK), crown(0, 0, 8, 0, 3.7, 3, PLANE_LEAF, 4)],
    ),
    [PropKind.Spruce]: tree(
      [
        trunk(0.17, 0.12, 1.4, 5, BARK), skirt(1.9, 2.8, 0.9, 9, SPRUCE_LEAF), skirt(1.55, 2.5, 2.4, 9, SPRUCE_LEAF),
        skirt(1.15, 2.2, 3.9, 8, SPRUCE_LEAF), skirt(0.72, 1.9, 5.3, 7, 0x4a7059),
      ],
      [skirt(1.9, 3.6, 0.8, 6, SPRUCE_LEAF), skirt(1.25, 4, 3.2, 6, SPRUCE_LEAF)],
      [skirt(1.8, 6.3, 0.8, 5, SPRUCE_LEAF)],
    ),
    [PropKind.Poplar]: tree(
      [trunk(0.24, 0.16, 2.2, 6, 0x8a8371), crown(2, 0, 7.2, 0, 1.35, 5.6, POPLAR_LEAF, 9), crown(1, 0.35, 5, 0.3, 1.25, 3, 0x69854b, 10)],
      [trunk(0.24, 0.16, 2.2, 3, 0x8a8371), crown(1, 0, 7.2, 0, 1.5, 5.6, POPLAR_LEAF, 9)],
      [leaves(new ConeGeometry(1.35, 10.5, 5, 1, true), POPLAR_LEAF, 0, 7, 0, 5)],
    ),
    [PropKind.StreetLamp]: {
      tiers: [
        merge([
          paint(pole(0.11, 7.5), STEEL, 0, 3.75, 0),
          paint(new CylinderGeometry(0.17, 0.2, 0.7, 6, 1, true), DARK, 0, 0.35, 0),
          paint(openBox(0.08, 0.08, 1.7, ['bottom']).rotateX(0.08), STEEL, 0, 7.5, -0.78),
          paint(openBox(0.34, 0.13, 0.75, ['bottom']), DARK, 0, 7.6, -LAMP_ARM),
          paint(box(0.27, 0.05, 0.62), 0xffc070, 0, 7.51, -LAMP_ARM, true),
        ]),
        merge([
          paint(new CylinderGeometry(0.07, 0.11, 7.5, 3, 1, true), STEEL, 0, 3.75, 0),
          paint(openBox(0.34, 0.16, 0.8, ['top']), 0xffc070, 0, 7.54, -LAMP_ARM, true),
        ]),
      ],
      reaches: [70, 420],
      casts: [true, false],
    },
    [PropKind.BusStop]: thing(
      [
        paint(box(4.4, 0.1, 1.9), 0x2f6f8a, 0, 2.62, 0),
        paint(box(4.1, 0.05, 0.12), 0xffe2b0, 0, 2.55, -0.5, true),
        paint(openBox(3.9, 1.85, 0.05, ['x']), 0x9fc0c8, 0, 1.45, 0.78),
        ...[-1.95, 0, 1.95].map((x) => paint(openBox(0.08, 2.6, 0.08, ['top', 'bottom']), DARK, x, 1.3, 0.8)),
        ...[-1.95, 1.95].map((x) => paint(openBox(0.08, 2.6, 0.08, ['top', 'bottom']), DARK, x, 1.3, -0.65)),
        // A panel for posters at one end, lit at night.
        paint(openBox(0.12, 1.9, 1.15, ['top', 'bottom']), DARK, 1.95, 1.4, 0.08),
        paint(openBox(0.14, 1.7, 0.95, ['top', 'bottom']), 0xf0e6d0, 1.95, 1.4, 0.08, true),
        paint(box(2.8, 0.07, 0.42), 0x8a6a48, -0.45, 0.48, 0.45),
        ...[-1.5, 0.6].map((x) => paint(openBox(0.07, 0.45, 0.36, ['top', 'bottom']), DARK, x, 0.22, 0.45)),
        paint(pole(0.05, 2.9), STEEL, -2.35, 1.45, -0.7),
        paint(box(0.6, 0.6, 0.04), 0x2b5fa8, -2.35, 2.75, -0.7),
        paint(box(0.4, 0.26, 0.06), 0xf3f3ee, -2.35, 2.75, -0.7),
      ],
      240,
    ),
    [PropKind.Fountain]: thing(
      [
        paint(new CylinderGeometry(3, 3.1, 0.6, 18), CONCRETE, 0, 0.3, 0),
        paint(new CylinderGeometry(2.7, 2.7, 0.02, 18), 0x5b93a6, 0, 0.62, 0),
        paint(new CylinderGeometry(0.9, 0.35, 1.2, 10), CONCRETE, 0, 1.2, 0),
      ],
      300,
    ),
    [PropKind.Fuel]: thing(
      [
        paint(box(11, 0.5, 7), 0xe4e6e8, 0, 4.9, 0),
        paint(box(9, 0.04, 0.5), 0xfff3d6, 0, 4.63, 0, true),
        paint(box(0.4, 4.7, 0.4), STEEL, -4, 2.35, 0),
        paint(box(0.4, 4.7, 0.4), STEEL, 4, 2.35, 0),
        paint(box(0.8, 1.6, 0.6), 0xb4442f, -2, 0.8, 0),
        paint(box(0.8, 1.6, 0.6), 0xb4442f, 2, 0.8, 0),
      ],
      420,
    ),
    [PropKind.Bench]: thing(
      [
        paint(openBox(1.8, 0.07, 0.42, ['bottom']), 0x8f6a44, 0, 0.45, 0),
        paint(openBox(1.8, 0.34, 0.05, ['bottom']).rotateX(0.18), 0x8f6a44, 0, 0.76, 0.25),
        ...[-0.7, 0.7].map((x) => paint(openBox(0.07, 0.43, 0.38, ['top', 'bottom']), 0xa9a499, x, 0.21, 0)),
      ],
      100,
    ),
    [PropKind.Fence]: {
      tiers: [
        merge([
          paint(openBox(0.07, 0.95, 0.07, ['bottom']), FENCE, -FENCE_LENGTH / 2, 0.475, 0),
          ...[0.84, 0.16].map((y) => paint(openBox(FENCE_LENGTH, 0.045, 0.04, ['x', 'bottom']), FENCE, 0, y, 0)),
          ...Array.from({ length: 9 }, (_, i) => paint(bar(), FENCE, (i + 0.5) * (FENCE_LENGTH / 9) - FENCE_LENGTH / 2, 0.5, 0)),
        ]),
        merge([0.84, 0.16].map((y) => paint(openBox(FENCE_LENGTH, 0.06, 0.04, ['x', 'bottom']), FENCE, 0, y, 0))),
      ],
      reaches: [32, 130],
      casts: [true, false],
    },
  };
  return { of, dispose: () => Object.values(of).forEach((m) => m.tiers.forEach((g) => g.dispose())) };
}

const FENCE = 0x4d6b5c;
/** Seen from both sides, and so thin that it needs no others. */
function bar(): BufferGeometry {
  return openBox(0.022, 0.68, 0.022, ['x', 'top', 'bottom']);
}
