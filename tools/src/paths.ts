import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CityConfig } from '@game/web/contracts/city';
import { isCityId, parseCityConfig } from '@game/web/contracts/city';

export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

export async function readCity(cityId: string): Promise<CityConfig> {
  if (!isCityId(cityId)) throw new Error(`"${cityId}" is not a valid city id`);
  const city = parseCityConfig(JSON.parse(await readFile(join(repoRoot, 'cities', `${cityId}.json`), 'utf8')));
  if (city.id !== cityId) throw new Error(`cities/${cityId}.json has the id "${city.id}"`);
  return city;
}

/** Where the game loads a city from. */
export function cityOutputDir(cityId: string): string {
  return join(repoRoot, 'web', 'public', 'cities', cityId);
}

/** Race circuits, made by `npm run routes`. Only the server reads them. */
export function routesFile(cityId: string): string {
  return join(repoRoot, 'cities', 'routes', `${cityId}.json`);
}
