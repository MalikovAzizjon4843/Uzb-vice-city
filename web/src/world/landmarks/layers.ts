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
  /** One tall window of dark glass with a white pointed line. */
  Glazing: 24,
  /** Carved white stone. */
  Relief: 25,
  /** Small white vaults below the edge of a roof. */
  Stalactite: 26,
  Medallion: 27,
  /** The dial. The shader adds hands that show the time of day. */
  Clock: 28,
  /** White straps around a round sign, in front of dark glass. */
  Girih: 29,
  /** One rib of a dome of plain glazed metal. */
  PlainRib: 30,
  /** One rib of a dome with rows of rosettes. */
  FlowerRib: 31,
  /** Zigzag lines of glazed bricks that run up a wall. */
  Zigzag: 32,
  /** Square letters as high as two men, around the drum of a great dome. Only strokes, like Writing. */
  GreatLetters: 33,
} as const;
export type Layer = (typeof Layer)[keyof typeof Layer];

/** Tiles that cover one rib from the foot of a dome to its tip. */
export const RIBS: ReadonlySet<number> = new Set([Layer.Rib, Layer.PlainRib, Layer.FlowerRib]);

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
  [Layer.Glazing]: [5, 22],
  [Layer.Relief]: [2, 2],
  [Layer.Stalactite]: [1.6, 3.2],
  [Layer.Medallion]: [4, 4],
  [Layer.Clock]: [2.5, 2.5],
  [Layer.Girih]: [4, 5.5],
  [Layer.PlainRib]: [2, 10],
  [Layer.FlowerRib]: [1.2, 9],
  [Layer.Zigzag]: [3.2, 3.2],
  [Layer.GreatLetters]: [9.2, 4.9],
};

/** Metres from a screen to the wall behind it. */
export const SCREEN_DEPTH = 1.1;
