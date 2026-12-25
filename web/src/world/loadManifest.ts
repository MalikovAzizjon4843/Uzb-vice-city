import type { CityManifest } from '../contracts/manifest';
import { assertManifest, manifestUrl } from '../contracts/manifest';

/** Null when the converter has not produced this city yet. */
export async function loadManifest(cityId: string): Promise<CityManifest | null> {
  const response = await fetch(manifestUrl(import.meta.env.BASE_URL, cityId), { cache: 'no-cache' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Manifest of ${cityId}: HTTP ${response.status}`);
  return assertManifest(await response.json(), cityId);
}
