/** How finely a car is built. */
export interface Detail {
  /** 2 the player's car, 1 cars in the traffic nearby and other racers, 0 far away. */
  readonly level: 0 | 1 | 2;
  /** Pieces along half the outline, up the wall, and rows from the edge of the deck to its middle. */
  readonly columns: number;
  readonly rows: number;
  readonly top: readonly number[];
  readonly arches: boolean;
  readonly crease: number;
}

export const FINE: Detail = { level: 2, columns: 48, rows: 9, top: [0, 0.008, 0.025, 0.06, 0.12, 0.2, 0.32, 0.46, 0.6, 0.75, 0.88, 1], arches: true, crease: 0.55 };
export const NEAR: Detail = { level: 1, columns: 24, rows: 3, top: [0, 0.03, 0.14, 1], arches: true, crease: 0.75 };
export const FAR: Detail = { level: 0, columns: 8, rows: 2, top: [0, 0.12, 1], arches: false, crease: 0.9 };
