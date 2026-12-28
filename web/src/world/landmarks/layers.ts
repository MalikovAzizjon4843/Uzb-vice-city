/** Layers of the landmark texture (tileAtlas.ts). Numbers go into vertices. */
export const Layer = {
  Plain: 0,
  Brick: 1,
  /** Glazed bricks set into buff ones as a net of diamonds, for wide walls. */
  Diamonds: 2,
  /** The same with nested diamonds, for minarets. */
  Shaft: 3,
  Star: 4,
  Arabesque: 5,
  /** A band of writing, seen from too far away to read: only strokes. */
  Writing: 6,
  Border: 7,
  Marble: 8,
  Muqarnas: 9,
  /** One rib of a dome. */
  Rib: 10,
  DomeTiles: 11,
  Drum: 12,
  Lattice: 13,
  Door: 14,
  /** A striped big cat before a rising sun, as on one of the portals. */
  CatAndSun: 15,
  /** Tall panel with a star medallion. */
  Panel: 16,
  /** Sun screens. What is open shows the next layer, deep behind it. */
  Screen: 17,
  Room: 18,
  Fins: 19,
  FinsRoom: 20,
  TopFloor: 21,
  Lobby: 22,
  Concrete: 23,
} as const;
export type Layer = (typeof Layer)[keyof typeof Layer];

export const LAYER_COUNT = Object.keys(Layer).length;

/** Metres that one tile covers: along the wall, and up. */
export const LAYER_SIZE: Readonly<Record<Layer, readonly [number, number]>> = {
  [Layer.Plain]: [4, 4],
  [Layer.Brick]: [2.4, 2.4],
  [Layer.Diamonds]: [6, 6],
  [Layer.Shaft]: [2.6, 3.6],
  [Layer.Star]: [2.2, 2.2],
  [Layer.Arabesque]: [3, 3],
  [Layer.Writing]: [4.5, 1.5],
  [Layer.Border]: [0.9, 0.9],
  [Layer.Marble]: [2.4, 2.4],
  [Layer.Muqarnas]: [1.6, 1.6],
  [Layer.Rib]: [0.8, 6],
  [Layer.DomeTiles]: [2, 2],
  [Layer.Drum]: [2, 2],
  [Layer.Lattice]: [1.2, 1.2],
  [Layer.Door]: [1.2, 2.6],
  [Layer.CatAndSun]: [5, 4],
  [Layer.Panel]: [2.6, 5],
  [Layer.Screen]: [2.4, 3.1],
  [Layer.Room]: [4.8, 3.1],
  [Layer.Fins]: [1.2, 3.1],
  [Layer.FinsRoom]: [4.8, 3.1],
  [Layer.TopFloor]: [4.8, 4],
  [Layer.Lobby]: [4.8, 4.2],
  [Layer.Concrete]: [4, 4],
};

/** Metres from a screen to the wall behind it. */
export const SCREEN_DEPTH = 1.1;
