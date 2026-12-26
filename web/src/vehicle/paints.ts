import type { components } from '../contracts/api';

/** The server knows the same ids: they are in api/openapi.yaml. */
export type PaintId = components['schemas']['PaintId'];

export interface Paint {
  readonly id: PaintId;
  readonly name: string;
  /** sRGB */
  readonly color: number;
}

/** What the garage offers for every car. */
export const PAINTS: readonly Paint[] = [
  { id: 'white', name: 'Oq', color: 0xe9e9e4 },
  { id: 'silver', name: 'Kumush', color: 0x9ea5ab },
  { id: 'black', name: 'Qora', color: 0x121417 },
  { id: 'red', name: 'Qizil', color: 0xb91c1c },
  { id: 'orange', name: "To'q sariq", color: 0xc2410c },
  { id: 'yellow', name: 'Sariq', color: 0xeab308 },
  { id: 'green', name: 'Yashil', color: 0x3f6b4a },
  { id: 'blue', name: "Ko'k", color: 0x1e3a8a },
];

export function isPaintId(value: unknown): value is PaintId {
  return PAINTS.some((p) => p.id === value);
}

/** The colour of a car that was never painted, as an id. */
export function ownPaint(color: number): PaintId | undefined {
  return PAINTS.find((p) => p.color === color)?.id;
}

export function paintColor(id: PaintId): number {
  return PAINTS.find((p) => p.id === id)!.color;
}
