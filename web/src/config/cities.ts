import type { CityConfig } from '../contracts/city';
import { parseCityConfig } from '../contracts/city';
import type { LandmarkConfig } from '../contracts/landmark';
import { parseLandmarks } from '../contracts/landmark';

// Every cities/*.json file is a city. A new one needs no code change.
const files = import.meta.glob<unknown>('../../../cities/*.json', { eager: true, import: 'default' });

export const cities: readonly CityConfig[] = Object.values(files)
  .map(parseCityConfig)
  .sort((a, b) => a.order - b.order);

/** City for ?city=, or the first visible one. Null when the requested id does not exist. */
export function selectCity(requestedId: string | null, list = cities): CityConfig | null {
  if (requestedId !== null) return list.find((c) => c.id === requestedId) ?? null;
  return list.find((c) => !c.hidden) ?? null;
}

/** The cities a player can choose. */
export function visibleCities(list = cities): readonly CityConfig[] {
  return list.filter((c) => !c.hidden);
}

/** The same page in another city. Other parameters stay. */
export function cityUrl(href: string, cityId: string): string {
  const url = new URL(href);
  url.searchParams.set('city', cityId);
  return url.href;
}

const landmarkFiles = import.meta.glob<unknown>('../../../cities/*/landmarks.json', { eager: true, import: 'default' });

/** Famous places of a city. Most cities have no such file. */
export function landmarksOf(cityId: string): readonly LandmarkConfig[] {
  const json = landmarkFiles[`../../../cities/${cityId}/landmarks.json`];
  return json === undefined ? [] : parseLandmarks(json);
}
