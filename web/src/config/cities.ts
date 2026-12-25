import type { CityConfig } from '../contracts/city';
import { parseCityConfig } from '../contracts/city';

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
