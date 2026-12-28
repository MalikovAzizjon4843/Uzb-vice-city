import { Lamp } from '../sculptor';
import type { Sculptor } from '../sculptor';
import { buildBibikhonim } from './bibikhonim';
import { buildClockTower, buildClockTowerTwin } from './clockTowers';
import { buildForumPalace } from './forumPalace';
import { buildHotelUzbekistan } from './hotelUzbekistan';
import { floodlight } from './madrasa';
import { buildSherdor } from './sherdor';
import { buildCascadeFountain, buildTimuridMuseum } from './timuridMuseum';
import { buildTillakori } from './tillakori';
import { buildUlugbek } from './ulugbek';

const clockLight = (y: number): number => 0.12 + 0.5 * Math.exp(-y / 12);

export interface LandmarkModel {
  build(to: Sculptor): void;
  /** Light from lamps on the ground at a height. */
  readonly flood?: (y: number) => number;
  /** Orange lamps by default. */
  readonly lamp?: Lamp;
}

/** What `model` in cities/{cityId}/landmarks.json can be. */
export const MODELS: Readonly<Record<string, LandmarkModel>> = {
  'hotel-uzbekistan': { build: buildHotelUzbekistan },
  'forum-palace': { build: buildForumPalace, flood: (y) => 0.16 + 0.5 * Math.exp(-y / 30), lamp: Lamp.White },
  'clock-tower': { build: buildClockTower, flood: clockLight, lamp: Lamp.White },
  'clock-tower-twin': { build: buildClockTowerTwin, flood: clockLight, lamp: Lamp.White },
  'timurid-museum': { build: buildTimuridMuseum, flood: (y) => 0.2 + 0.45 * Math.exp(-y / 12), lamp: Lamp.White },
  'cascade-fountain': { build: buildCascadeFountain, lamp: Lamp.White, flood: () => 0.4 },
  bibikhonim: { build: buildBibikhonim, flood: floodlight },
  ulugbek: { build: buildUlugbek, flood: floodlight },
  sherdor: { build: buildSherdor, flood: floodlight },
  tillakori: { build: buildTillakori, flood: floodlight },
};
