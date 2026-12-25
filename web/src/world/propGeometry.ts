import type { BufferGeometry } from 'three';
import { BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, IcosahedronGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PropKind } from './build/payload';

/** Low-poly models made in code. Each is one geometry, so all copies in a block are one draw call. */

const STEEL = 0x6b7075;
const DARK = 0x2c2f33;
const BARK = 0x6a5238;
const LEAF = 0x59793a;
const LEAF_LIGHT = 0x6c8c46;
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

export interface PropGeometries {
  readonly near: Readonly<Record<PropKind, BufferGeometry>>;
  readonly farTree: BufferGeometry;
  dispose(): void;
}

/** Front of every model faces -Z. */
export function createPropGeometries(): PropGeometries {
  const near: Record<PropKind, BufferGeometry> = {
    [PropKind.Tree]: merge([
      paint(new CylinderGeometry(0.14, 0.24, 3, 6, 1, true), BARK, 0, 1.5, 0),
      paint(new IcosahedronGeometry(2.1, 1).scale(1, 0.95, 1), LEAF, 0, 4.4, 0),
      paint(new IcosahedronGeometry(1.4, 0), LEAF_LIGHT, 0.8, 5.7, 0.5),
    ]),
    [PropKind.StreetLamp]: merge([
      paint(pole(0.12, 7.6), STEEL, 0, 3.8, 0),
      paint(box(0.1, 0.1, 1.8), STEEL, 0, 7.55, -0.8),
      paint(box(0.32, 0.12, 0.7), 0xffd9a0, 0, 7.46, -1.6, true),
    ]),
    // Lamps stay dark: traffic lights are switched by the traffic system.
    [PropKind.TrafficSignal]: merge([
      paint(pole(0.1, 4.2), STEEL, 0, 2.1, 0),
      paint(box(0.34, 1, 0.3), DARK, 0, 3.7, -0.15),
    ]),
    [PropKind.BusStop]: merge([
      paint(box(4, 0.12, 1.7), STEEL, 0, 2.6, 0),
      paint(box(4, 2, 0.08), 0x9fb6bd, 0, 1.4, 0.75),
      paint(box(0.1, 2.6, 0.1), DARK, -1.9, 1.3, -0.6),
      paint(box(0.1, 2.6, 0.1), DARK, 1.9, 1.3, -0.6),
      paint(box(2.6, 0.1, 0.45), 0x8a6a48, 0, 0.5, 0.45),
    ]),
    [PropKind.Fountain]: merge([
      paint(new CylinderGeometry(3, 3.1, 0.6, 18), CONCRETE, 0, 0.3, 0),
      paint(new CylinderGeometry(2.7, 2.7, 0.02, 18), 0x5b93a6, 0, 0.62, 0),
      paint(new CylinderGeometry(0.9, 0.35, 1.2, 10), CONCRETE, 0, 1.2, 0),
    ]),
    [PropKind.Fuel]: merge([
      paint(box(11, 0.5, 7), 0xe4e6e8, 0, 4.9, 0),
      paint(box(9, 0.04, 0.5), 0xfff3d6, 0, 4.63, 0, true),
      paint(box(0.4, 4.7, 0.4), STEEL, -4, 2.35, 0),
      paint(box(0.4, 4.7, 0.4), STEEL, 4, 2.35, 0),
      paint(box(0.8, 1.6, 0.6), 0xb4442f, -2, 0.8, 0),
      paint(box(0.8, 1.6, 0.6), 0xb4442f, 2, 0.8, 0),
    ]),
  };
  const farTree = merge([paint(new ConeGeometry(2.1, 5.6, 5, 1, true).toNonIndexed(), LEAF, 0, 4.2, 0)]);
  return {
    near,
    farTree,
    dispose() {
      Object.values(near).forEach((g) => g.dispose());
      farTree.dispose();
    },
  };
}
