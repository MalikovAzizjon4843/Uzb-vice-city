import type { BlockData, Building } from '../../contracts/block';
import { BuildingKind, HeightSource, RoadClass, RoofShape } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { signedArea } from '../../contracts/geo';
import { LEVEL_HEIGHT } from '../../contracts/units';
import type { Rgb } from './meshWriter';
import { centroid, distanceToSegment, hash01 } from './polygon';

/**
 * What the walls of a building look like. A wall is a grid of bays and floors, and a layout says which tile of the
 * texture stands in each. The shader and the geometry of balconies and entrances read the same layouts.
 */

/** Layers of the texture, painted in facadeAtlas.ts. */
export const Tile = {
  PlasterWall: 0, PanelWall: 1, BrickWall: 2, StoneWall: 3,
  PanelWindow: 4, PanelWindowAc: 5, PanelWide: 6, PanelOrnament: 7, PanelBalcony: 8, PanelLoggia: 9, PanelStairs: 10,
  PanelDoor: 11, PanelNaqsh: 12,
  BrickWindow: 13, BrickWindowAc: 14, BrickArch: 15, BrickBalcony: 16, BrickDoor: 17,
  Curtain: 18, CurtainBand: 19, Lobby: 20,
  CivicBase: 21, CivicTall: 22, CivicTop: 23, CivicPlain: 24, CivicDoor: 25,
  ShopWide: 26, ShopSplit: 27, ShopDoor: 28, ShopUpper: 29,
  YardWall: 30, YardWindow: 31, YardGate: 32,
  LatticeStar: 33, LatticeRings: 34, Fins: 35, ScreenBase: 36, ScreenDoor: 37,
  ShedWall: 38, ShedStrip: 39, ShedGate: 40,
  MonumentWall: 41, MonumentNiche: 42, Frieze: 43,
  Signs: 44,
  CurtainGrid: 45, CurtainPier: 46, Crown: 47,
} as const;
export type Tile = (typeof Tile)[keyof typeof Tile];

/** Bays after which a layout repeats. */
export const PERIOD = 8;
/** Column of the entrance in the layouts of front walls. */
export const ENTRANCE = 1;
const ROWS = 3;

/** Which tile may stand in the place of another, in about every fourth bay. */
const ALTERNATIVE: Partial<Record<Tile, Tile>> = {
  [Tile.PanelWindow]: Tile.PanelWindowAc,
  [Tile.BrickWindow]: Tile.BrickWindowAc,
};
/** Share of lit windows at night. Shops and entrances never sleep. */
const LIT: Partial<Record<Tile, number>> = {
  [Tile.ShopWide]: 0.93, [Tile.ShopSplit]: 0.93, [Tile.ShopDoor]: 1, [Tile.Lobby]: 1,
  [Tile.PanelStairs]: 0.8, [Tile.PanelDoor]: 1, [Tile.BrickDoor]: 1, [Tile.CivicDoor]: 1, [Tile.ScreenDoor]: 1,
  [Tile.Curtain]: 0.3, [Tile.CurtainBand]: 0.3, [Tile.CivicBase]: 0.2, [Tile.CivicTall]: 0.2, [Tile.CivicTop]: 0.2,
  [Tile.CurtainGrid]: 0.3, [Tile.CurtainPier]: 0.12, [Tile.Crown]: 0,
  [Tile.CivicPlain]: 0.2, [Tile.ShedStrip]: 0.15, [Tile.MonumentNiche]: 0.5,
};
const USUALLY_LIT = 0.36;
/** How much of the sky the glass shows. */
const GLOSS: Partial<Record<Tile, number>> = {
  [Tile.Curtain]: 1, [Tile.CurtainBand]: 0.8, [Tile.CurtainGrid]: 0.7, [Tile.CurtainPier]: 0.6, [Tile.Lobby]: 0.5, [Tile.ShopWide]: 0.25, [Tile.ShopSplit]: 0.25, [Tile.ShopDoor]: 0.25,
};

type Row = readonly Tile[];
type Layout = readonly [ground: Row, upper: Row, top: Row];

/** Repeats a short pattern over the whole period. */
const row = (...tiles: Tile[]): Row => Array.from({ length: PERIOD }, (_, i) => tiles[i % tiles.length]!);
const layout = (ground: Row, upper: Row, top: Row = upper): Layout => [ground, upper, top];

const SHOP_ROW = row(Tile.ShopWide, Tile.ShopDoor, Tile.ShopSplit, Tile.ShopWide, Tile.ShopSplit, Tile.ShopDoor, Tile.ShopWide, Tile.ShopSplit);
/** Shops with the entrance of the house between them. */
const shopsAround = (door: Tile): Row => SHOP_ROW.map((t, i) => (i === ENTRANCE ? door : t));

const WALL_COLORS = {
  // Light beige and white first of all, as in the real streets.
  panel: [0xe9e2d2, 0xf0ece2, 0xdccfb6, 0xe4d8c0, 0xd8d5cb, 0xeadfc8, 0xd3c6ab, 0xe6e4dc],
  plaster: [0xefe6d2, 0xf3efe6, 0xe3d2ae, 0xe9dcc2, 0xdcc9a4, 0xf0e4c8, 0xe2d8c8, 0xe7cfae],
  brick: [0xe0c896, 0xd3b683, 0xe8d8b4, 0xd9bd95, 0xeee3ca, 0xd0a883, 0xdcc6a0],
  // Close to the shade of the glass, or a tower turns into stripes at a distance.
  modern: [0x9ea6aa, 0xb3aea2, 0x8b959b, 0xbcb3a2, 0xa39a8c, 0x98a3a0],
  stone: [0xf1ece0, 0xe8dec8, 0xe2d6bc, 0xf4f1ea, 0xdfd3bd],
  shed: [0xb4b7b4, 0xa3aeb4, 0xc4b9a4, 0x9aa69e],
  monument: [0xd9bf8e, 0xd2b683, 0xdfc89c, 0xccae7c],
} as const satisfies Record<string, readonly Rgb[]>;

/** Balconies, doors, signs and ornaments. */
export const ACCENTS: readonly Rgb[] = [
  0x2f8f98, 0x3f6fa3, 0xa8663c, 0x6f8f5a, 0xd9cfb8, 0x9c4a3a, 0xc79a4a, 0x7a6a5c, 0xe8e4da, 0x4f7f78,
];
const TURQUOISE = [0, 1], WOOD = [2, 7, 5, 9, 0], CALM = [4, 8, 6, 0, 1, 3, 2], SIGNAL = [0, 1, 5, 3, 2, 9];
/** Window frames: mostly white, also brown, grey and dark. */
export const FRAMES: readonly Rgb[] = [0xf2f0ea, 0x6e5440, 0xa9adae, 0x4a4f53];

interface Design {
  /** The wall to a street with its entrance, the same with shops on the ground floor, the others, the narrow ones. */
  readonly front: Layout;
  readonly shops: Layout | null;
  readonly back: Layout;
  readonly end: Layout;
  /** For pieces of wall that are too short for a window. */
  readonly blank: Layout;
  readonly colors: readonly Rgb[];
  readonly accents: readonly number[];
  readonly frames: readonly number[];
  /** Width of a bay in metres. */
  readonly bay: number;
  /** How far the cornice sticks out, 0 for none. */
  readonly cornice: number;
}

const { PanelWindow: W, PanelWide: WW, PanelBalcony: B, PanelLoggia: L, PanelStairs: S, PanelDoor: D, PanelWall: P, PanelNaqsh: Q } = Tile;
const { PanelOrnament: O, BrickWindow: K, BrickArch: A, BrickBalcony: KB, BrickDoor: KD, BrickWall: KW } = Tile;
const blank = (wall: Tile, top: Tile = wall): Layout => layout(row(wall), row(wall), row(top));

function panel(ground: Row, upper: Row, back: Row, end: Row): Design {
  return {
    front: layout(ground, upper), shops: layout(shopsAround(D), upper), back: layout(row(W), back), end: layout(row(P), end),
    blank: blank(P), colors: WALL_COLORS.panel, accents: CALM, frames: [0, 0, 1, 2], bay: 3.2, cornice: 0.22,
  };
}

function brick(upper: Row, back: Row, base: Tile): Design {
  return {
    front: layout(row(base, KD, base, base), upper), shops: layout(shopsAround(KD), upper), back: layout(row(base), back),
    end: layout(row(KW), row(KW, base, KW)), blank: blank(KW), colors: WALL_COLORS.brick, accents: WOOD, frames: [0, 0, 1],
    bay: 2.9, cornice: 0.4,
  };
}

/** The entrance floor and the crown go all around the building. */
function glass(upper: Row): Design {
  const all = layout(row(Tile.Lobby), upper, row(Tile.Crown));
  return {
    front: all, shops: null, back: all, end: all, blank: blank(Tile.PlasterWall, Tile.Crown),
    colors: WALL_COLORS.modern, accents: [1, 9, 7, 0], frames: [2, 3, 3], bay: 3, cornice: 0.3,
  };
}

function civic(upper: Tile, top: Tile): Design {
  const plain = layout(row(Tile.CivicBase), row(Tile.CivicPlain));
  return {
    front: layout(row(Tile.CivicBase, Tile.CivicDoor, ...Array<Tile>(6).fill(Tile.CivicBase)), row(upper), row(top)), shops: null,
    back: plain, end: plain, blank: layout(row(Tile.StoneWall), row(Tile.PlasterWall)), colors: WALL_COLORS.stone, accents: WOOD,
    frames: [0, 1, 1], bay: 3.5, cornice: 0.65,
  };
}

function screen(tile: Tile, upper: Row): Design {
  const all = layout(row(Tile.ScreenBase), upper);
  return {
    front: layout(row(Tile.ScreenBase, Tile.ScreenDoor, Tile.ScreenBase, Tile.ScreenBase), upper), shops: layout(shopsAround(Tile.ScreenDoor), upper),
    back: all, end: layout(row(Tile.StoneWall), row(Tile.PlasterWall, tile, tile)), blank: layout(row(Tile.StoneWall), row(Tile.PlasterWall)),
    colors: WALL_COLORS.panel, accents: CALM, frames: [0, 2, 3], bay: 3.1, cornice: 0.5,
  };
}

function shops(upper: Row): Design {
  return {
    front: layout(SHOP_ROW, upper), shops: null, back: layout(row(Tile.PlasterWall, Tile.ShopUpper, Tile.PlasterWall), upper),
    end: layout(row(Tile.PlasterWall), row(Tile.PlasterWall, Tile.ShopUpper, Tile.ShopUpper)), blank: blank(Tile.PlasterWall),
    colors: WALL_COLORS.plaster, accents: SIGNAL, frames: [0, 2, 3], bay: 3.6, cornice: 0.25,
  };
}

function yard(front: Row, upper: Row): Design {
  return {
    front: layout(front, upper), shops: layout(SHOP_ROW, upper), back: layout(row(Tile.YardWall, Tile.YardWall, Tile.YardWindow, Tile.YardWall), upper),
    end: layout(row(Tile.YardWall), row(Tile.PlasterWall)), blank: layout(row(Tile.YardWall), row(Tile.PlasterWall)),
    colors: WALL_COLORS.plaster, accents: WOOD, frames: [0, 1], bay: 3.1, cornice: 0,
  };
}

/** Every design has a style, by which buildings choose. The order is what `Look.design` means. */
export const DESIGNS = {
  panelPlain: panel(row(W, D, W, W, WW, W, W, W), row(W, S, W, B, WW, W, B, W), row(W, W, L, W, W), row(P)),
  panelBalconies: panel(row(WW, D, WW, WW), row(L, S, L, WW, B, B, WW, L), row(WW, B, WW), row(P, Q, Q, P)),
  panelOrnament: panel(row(W, D, W, W), row(O, S, O, O, B, O, O, B), row(O, W), row(Q)),
  brickSquare: brick(row(K, K, K, KB, K, K, KB, K), row(K), K),
  brickArched: brick(row(A), row(A, A, K), A),
  glassCurtain: glass(row(Tile.Curtain, Tile.Curtain, Tile.Curtain, Tile.Curtain, Tile.Curtain, Tile.CurtainPier, Tile.Curtain, Tile.CurtainPier)),
  glassBands: glass(row(Tile.CurtainBand, Tile.CurtainBand, Tile.CurtainBand, Tile.CurtainPier)),
  glassGrid: glass(row(Tile.CurtainGrid)),
  civicColumns: civic(Tile.CivicTall, Tile.CivicTop),
  civicPlain: civic(Tile.CivicPlain, Tile.CivicPlain),
  screenStars: screen(Tile.LatticeStar, row(Tile.LatticeStar)),
  screenRings: screen(Tile.LatticeRings, row(Tile.LatticeRings, Tile.LatticeRings, O)),
  screenFins: screen(Tile.Fins, row(Tile.Fins)),
  shopsPlain: shops(row(Tile.ShopUpper)),
  shopsScreen: shops(row(Tile.ShopUpper, Tile.LatticeRings, Tile.ShopUpper)),
  yardGate: yard(row(Tile.YardWall, Tile.YardGate, Tile.YardWall, Tile.YardWindow, Tile.YardWindow), row(Tile.YardWindow, Tile.PlasterWall)),
  yardWindows: yard(row(Tile.YardWindow, Tile.YardGate, Tile.YardWindow, Tile.YardWindow, Tile.YardWall), row(Tile.YardWindow)),
  shed: {
    front: layout(row(Tile.ShedWall, Tile.ShedGate, Tile.ShedWall, Tile.ShedWall), row(Tile.ShedStrip)), shops: null,
    back: layout(row(Tile.ShedWall), row(Tile.ShedStrip)), end: blank(Tile.ShedWall), blank: blank(Tile.ShedWall),
    colors: WALL_COLORS.shed, accents: [7, 1, 9], frames: [2], bay: 4, cornice: 0,
  },
  monument: {
    front: layout(row(Tile.MonumentNiche), row(Tile.MonumentWall), row(Tile.Frieze)), shops: null,
    back: layout(row(Tile.MonumentNiche), row(Tile.MonumentWall), row(Tile.Frieze)),
    end: layout(row(Tile.MonumentWall, Tile.MonumentNiche, Tile.MonumentWall), row(Tile.MonumentWall), row(Tile.Frieze)),
    blank: blank(Tile.MonumentWall, Tile.Frieze), colors: WALL_COLORS.monument, accents: TURQUOISE, frames: [1], bay: 3.4, cornice: 0,
  },
} as const satisfies Record<string, Design>;
export type DesignName = keyof typeof DESIGNS;
const NAMES = Object.keys(DESIGNS) as DesignName[];

const SIDES = ['front', 'shops', 'back', 'end', 'blank'] as const;
type Side = (typeof SIDES)[number];
export const LAYOUT_COUNT = NAMES.length * SIDES.length;

function layoutOf(index: number): Layout {
  const design: Design = DESIGNS[NAMES[Math.floor(index / SIDES.length)]!];
  return design[SIDES[index % SIDES.length]!] ?? design.front;
}

/** For the shader, PERIOD texels wide, ROWS for each layout: tile, alternative, share of lit windows, gloss. */
export function layoutTable(): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  for (let i = 0; i < LAYOUT_COUNT; i++) {
    for (const tiles of layoutOf(i)) {
      for (const t of tiles) {
        out.push(t, ALTERNATIVE[t] ?? t, Math.round((LIT[t] ?? USUALLY_LIT) * 255), Math.round((GLOSS[t] ?? 0) * 255));
      }
    }
  }
  return new Uint8Array(out);
}

/** A tall building needs a higher crown to be seen from afar. */
export const TALL = 10;
const topFloors = (levels: number): number => (levels >= TALL ? 2 : 1);

/** The tile of a bay. The shader does the same with the numbers of `wallCode`. */
export function tileAt({ layout: index, phase, levels }: Wall, column: number, floor: number): Tile {
  const at = floor === 0 ? 0 : floor >= levels - topFloors(levels) ? ROWS - 1 : 1;
  return layoutOf(index)[at]![(column + phase) % PERIOD]!;
}

export interface Look {
  readonly design: DesignName;
  readonly wall: Rgb;
  /** Indices into ACCENTS and FRAMES. */
  readonly accent: number;
  readonly frame: number;
  /** Dirt, 0 to 3. */
  readonly age: number;
  readonly shops: boolean;
  /** Width of a bay in metres. */
  readonly bay: number;
  readonly seed: number;
  /** For each edge of the outline whether it looks at a street. */
  readonly fronts: readonly boolean[];
}

export interface Wall {
  readonly layout: number;
  readonly phase: number;
  readonly levels: number;
  readonly columns: number;
}

/** A wall narrower than this has no windows. */
const MIN_BAY = 1.9;
/** Up to this many bays a side wall counts as an end wall. */
const END_COLUMNS = 5;

/** `floor` is where the wall starts: a part of a building that hangs in the air has no entrance. */
export function planWall(look: Look, length: number, levels: number, front: boolean, grounded: boolean): Wall {
  const columns = length < MIN_BAY ? 0 : Math.max(1, Math.round(length / look.bay));
  const side: Side = columns === 0 ? 'blank' : front ? (look.shops ? 'shops' : 'front') : columns <= END_COLUMNS ? 'end' : 'back';
  const all = NAMES.indexOf(look.design) * SIDES.length + SIDES.indexOf(side);
  // The entrance is in the middle of a short wall and close to the start of a long one, where it repeats. Civic buildings
  // have their main one in the middle.
  const isCivic = look.design === 'civicColumns' || look.design === 'civicPlain';
  const entrance = columns <= PERIOD || isCivic ? Math.floor(columns / 2) : 2 + (look.seed % 4);
  const phase = front ? (((ENTRANCE - entrance) % PERIOD) + PERIOD) % PERIOD : columns <= END_COLUMNS ? 0 : look.seed % PERIOD;
  // One floor more below the ground leaves the ground row out.
  return { layout: all, phase, levels: Math.min(63, grounded ? levels : levels + 1), columns };
}

/** Whole numbers below 2^24, which a float keeps exactly. 0 is left for everything that is not a wall. */
export function wallCode({ layout: index, phase, levels }: Wall): number {
  return 1 + index + 128 * phase + 1024 * levels;
}
export function lookCode({ seed, accent, frame, age }: Look): number {
  return (seed % 251) + 256 * accent + 4096 * frame + 16384 * age;
}

type Chances = readonly DesignName[];
const PANELS: Chances = ['panelPlain', 'panelBalconies', 'panelOrnament'];
const BRICKS: Chances = ['brickSquare', 'brickArched'];
const GLASSES: Chances = ['glassCurtain', 'glassBands', 'glassGrid'];
const SCREENS: Chances = ['screenStars', 'screenRings', 'screenFins'];
const YARDS: Chances = ['yardGate', 'yardWindows'];
const ROWS_OF_SHOPS: Chances = ['shopsPlain', 'shopsScreen'];

/** Which designs suit a building, by its kind, floors and area. */
export function designsFor(b: Building): Chances {
  const height = b.height - b.minHeight;
  const levels = Math.max(1, Math.round(height / LEVEL_HEIGHT));
  const area = Math.max(1, -signedArea(b.rings[0]!));
  const loose = b.kind === BuildingKind.Other || b.kind === BuildingKind.Civic;
  const tower = height > 11 && height > 1.3 * Math.sqrt(area);
  if (b.kind === BuildingKind.Mosque || b.roof === RoofShape.Dome || (loose && tower)) return ['monument'];
  switch (b.kind) {
    case BuildingKind.House:
      return levels <= 2 ? YARDS : BRICKS;
    case BuildingKind.Apartments:
      if (levels <= 2) return BRICKS;
      if (levels <= 4) return [...PANELS, ...BRICKS];
      return levels <= 10 ? PANELS : [...PANELS, 'glassGrid'];
    case BuildingKind.Office:
      if (levels >= 7) return GLASSES;
      if (area < 250) return BRICKS;
      return levels <= 2 ? [...BRICKS, 'screenFins'] : ['screenStars', 'glassGrid', 'civicPlain', 'screenRings', 'glassCurtain', 'civicColumns'];
    case BuildingKind.Retail:
      return levels >= 5 ? GLASSES : ROWS_OF_SHOPS;
    case BuildingKind.Hotel:
      return levels >= 5 ? SCREENS : [...BRICKS, 'civicPlain'];
    case BuildingKind.School:
      return levels === 1 && area < 400 ? YARDS : [...BRICKS, 'screenFins', 'panelOrnament'];
    case BuildingKind.Hospital:
      return levels === 1 ? BRICKS : ['screenRings', 'panelOrnament', 'panelPlain'];
    case BuildingKind.Civic:
      if (area < 250) return levels >= 2 ? BRICKS : YARDS;
      return levels >= 7 ? ['screenStars', 'glassBands'] : levels === 1 ? BRICKS : ['civicColumns', 'civicColumns', 'civicPlain', 'screenStars'];
    case BuildingKind.Industrial:
    case BuildingKind.Garage:
      return ['shed'];
    default:
      if (levels <= 2 && area < 700) return levels === 2 && area > 150 ? [...YARDS, ...BRICKS] : YARDS;
      if (b.heightSource !== HeightSource.Estimate && levels >= 5) return [...SCREENS, 'glassBands'];
      return levels <= 2 ? [...BRICKS, 'shopsPlain'] : [...BRICKS, 'screenFins', 'civicPlain'];
  }
}

/** Whether the ground floor has shop windows on its fronts. */
export function hasShops(look: Look): boolean {
  return look.shops || ROWS_OF_SHOPS.includes(look.design);
}

/** Neighbours closer than this, metres between the middles, must differ. */
const NEIGHBOUR = 70;
/** A street farther than this from a wall is not its street. */
const STREET_REACH = 45;

/** Looks for all buildings of a block, chosen together so that neighbours differ. */
export function planLooks(block: BlockData): Look[] {
  const streets: number[] = [];
  for (const road of block.roads) {
    if (road.class > RoadClass.Living || road.tunnel) continue;
    for (let i = 0; i + 3 < road.points.length; i += 2) streets.push(...road.points.slice(i, i + 4));
  }
  const done: { x: number; z: number; key: string }[] = [];
  return block.buildings.map((b) => {
    const { x, z } = centroid(b.rings[0]!);
    const near = new Set(done.filter((d) => Math.hypot(d.x - x, d.z - z) < NEIGHBOUR).map((d) => d.key));
    const fronts = findFronts(b.rings[0]!, streets);
    let look = makeLook(b, 0, fronts);
    for (let attempt = 1; attempt < 8 && near.has(keyOf(look)); attempt++) look = makeLook(b, attempt, fronts);
    done.push({ x, z, key: keyOf(look) });
    return look;
  });
}

const keyOf = (look: Look): string => `${look.design} ${look.wall >> 16}`;

function makeLook(b: Building, attempt: number, fronts: readonly boolean[]): Look {
  const random = (what: number): number => hash01(b.seed, what, attempt);
  const from = <T>(list: readonly T[], what: number): T => list[Math.floor(random(what) * list.length)]!;
  const design = from(designsFor(b), 1);
  const plan: Design = DESIGNS[design];
  const levels = Math.round((b.height - b.minHeight) / LEVEL_HEIGHT);
  const facesStreet = fronts.includes(true);
  const canSell = b.kind === BuildingKind.Apartments || b.kind === BuildingKind.Other || b.kind === BuildingKind.Office;
  return {
    design,
    wall: tint(from(plan.colors, 2), 0.95 + 0.07 * random(3)),
    accent: from(plan.accents, 4),
    frame: from(plan.frames, 5),
    age: plan === DESIGNS.glassCurtain ? 0 : Math.floor(random(6) * 4),
    shops: plan.shops !== null && canSell && facesStreet && random(7) < (levels >= 3 ? 0.5 : 0.22),
    bay: plan.bay * (0.9 + 0.22 * random(8)),
    seed: Math.floor(random(9) * 65536),
    fronts,
  };
}

function tint(color: Rgb, by: number): Rgb {
  const part = (shift: number): number => Math.min(255, Math.round(((color >> shift) & 255) * by)) << shift;
  return part(16) | part(8) | part(0);
}

/** A front looks at a street that is not far. Without one the longest wall is the front. */
function findFronts(ring: FlatPoints, streets: readonly number[]): boolean[] {
  const n = ring.length;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i += 2) {
    minX = Math.min(minX, ring[i]!);
    maxX = Math.max(maxX, ring[i]!);
    minZ = Math.min(minZ, ring[i + 1]!);
    maxZ = Math.max(maxZ, ring[i + 1]!);
  }
  const near: number[] = [];
  for (let s = 0; s < streets.length; s += 4) {
    const ax = streets[s]!, az = streets[s + 1]!, bx = streets[s + 2]!, bz = streets[s + 3]!;
    if (Math.max(ax, bx) < minX - STREET_REACH || Math.min(ax, bx) > maxX + STREET_REACH) continue;
    if (Math.max(az, bz) < minZ - STREET_REACH || Math.min(az, bz) > maxZ + STREET_REACH) continue;
    near.push(ax, az, bx, bz);
  }
  const fronts: boolean[] = [];
  let longest = 0, longestLength = 0;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const ax = ring[i]!, az = ring[i + 1]!, bx = ring[j]!, bz = ring[j + 1]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (length > longestLength) [longest, longestLength] = [i / 2, length];
    let distance = STREET_REACH, facing = 0;
    const x = (ax + bx) / 2, z = (az + bz) / 2;
    for (let s = 0; length > 0 && s < near.length; s += 4) {
      const hit = distanceToSegment(x, z, near[s]!, near[s + 1]!, near[s + 2]!, near[s + 3]!);
      if (hit.distance >= distance) continue;
      distance = hit.distance;
      const dx = near[s]! + (near[s + 2]! - near[s]!) * hit.t - x, dz = near[s + 1]! + (near[s + 3]! - near[s + 1]!) * hit.t - z;
      facing = (dx * -(bz - az) + dz * (bx - ax)) / (length * Math.max(distance, 0.01));
    }
    fronts.push(facing > 0.7);
  }
  if (!fronts.includes(true)) fronts[longest] = true;
  return fronts;
}
