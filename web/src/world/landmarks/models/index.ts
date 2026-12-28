import type { Sculptor } from '../sculptor';
import { buildHotelUzbekistan } from './hotelUzbekistan';
import { floodlight } from './madrasa';
import { buildSherdor } from './sherdor';
import { buildTillakori } from './tillakori';
import { buildUlugbek } from './ulugbek';

export interface LandmarkModel {
  build(to: Sculptor): void;
  /** Light from lamps on the ground at a height. */
  readonly flood?: (y: number) => number;
}

/** What `model` in cities/{cityId}/landmarks.json can be. */
export const MODELS: Readonly<Record<string, LandmarkModel>> = {
  'hotel-uzbekistan': { build: buildHotelUzbekistan },
  ulugbek: { build: buildUlugbek, flood: floodlight },
  sherdor: { build: buildSherdor, flood: floodlight },
  tillakori: { build: buildTillakori, flood: floodlight },
};
