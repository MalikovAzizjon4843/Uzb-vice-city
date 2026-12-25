export interface Box {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly halfLength: number;
  readonly halfWidth: number;
}

/** True when two upright boxes seen from above overlap or are closer than `margin` on every axis. */
export function boxesTouch(a: Box, b: Box, margin = 0): boolean {
  const dx = a.x - b.x, dz = a.z - b.z;
  const reach = Math.hypot(a.halfLength, a.halfWidth) + Math.hypot(b.halfLength, b.halfWidth) + margin;
  if (dx * dx + dz * dz > reach * reach) return false;
  for (const h of [a.heading, a.heading + Math.PI / 2, b.heading, b.heading + Math.PI / 2]) {
    const x = Math.sin(h), z = -Math.cos(h);
    const size = (c: Box): number =>
      Math.abs(Math.cos(c.heading - h)) * c.halfLength + Math.abs(Math.sin(c.heading - h)) * c.halfWidth;
    if (Math.abs(dx * x + dz * z) > size(a) + size(b) + margin) return false;
  }
  return true;
}
