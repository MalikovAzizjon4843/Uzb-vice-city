import type { BufferGeometry } from 'three';
import { BoxGeometry, BufferAttribute, Color, CylinderGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Building blocks for low-poly models. Each model is one geometry, so all its copies are one draw call. */

/** Sets the colour (sRGB hex) and the part number that shaders read. */
export function part(geometry: BufferGeometry, color: number, id = 0): BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  const count = g.getAttribute('position').count;
  const c = new Color(color);
  const rgb = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) rgb.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new BufferAttribute(rgb, 3));
  g.setAttribute('part', new BufferAttribute(new Float32Array(count).fill(id), 1));
  return g;
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y, z);
}

export interface Slab {
  readonly y: number;
  /** Half width, front (-Z) and back (+Z). */
  readonly w: number;
  readonly front: number;
  readonly back: number;
}

/** A body between two horizontal rectangles of different size. */
export function taper(low: Slab, high: Slab): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const s = p.getY(i) < 0 ? low : high;
    p.setXYZ(i, Math.sign(p.getX(i)) * s.w, s.y, p.getZ(i) < 0 ? s.front : s.back);
  }
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  return flat;
}

export function cylinder(top: number, bottom: number, height: number, sides: number, open = false): BufferGeometry {
  return new CylinderGeometry(top, bottom, height, sides, 1, open);
}

export function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Model parts have different attributes');
  return merged;
}
