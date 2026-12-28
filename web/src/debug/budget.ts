import type { QualityName } from '../contracts/quality';

interface Budget {
  readonly drawCalls: number;
  readonly triangles: number;
}
const USUAL: Budget = { drawCalls: 300, triangles: 1_000_000 };

/** Limits for one frame. The download limits are checked by scripts/check-size.mjs. */
export const BUDGETS: Readonly<Record<QualityName, Budget>> = { low: USUAL, medium: USUAL, high: USUAL, ultra: { drawCalls: 600, triangles: 2_500_000 } };
