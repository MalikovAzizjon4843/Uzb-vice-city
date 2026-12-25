import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import { quadkeysOf } from './footprints';
import type { LatLonBox } from './osm/types';
import { repoRoot } from './paths';

// Every source here is listed in docs/assets.md.
const OSM_URL = 'https://download.geofabrik.de/asia/uzbekistan-latest.osm.pbf';
const FOOTPRINT_REGION = 'Uzbekistan';
const FOOTPRINT_HOST = 'https://bfppub.blob.core.windows.net/%24web/';
const FOOTPRINT_INDEX = `${FOOTPRINT_HOST}2026-11-12/dataset-links.csv`;

const run = promisify(execFile);

/** Raw map data is large and must never be committed, so it lives outside the repository. */
export function dataDir(): string {
  const dir =
    process.env['CITY_DATA_DIR'] ??
    join(process.env['LOCALAPPDATA'] ?? join(homedir(), '.cache'), 'city-game-data');
  if (!relative(repoRoot, dir).startsWith('..') && relative(repoRoot, dir) !== dir) {
    throw new Error(`CITY_DATA_DIR must be outside the repository: ${dir}`);
  }
  return dir;
}

export function fetchOsm(): Promise<string> {
  return fetchOnce(OSM_URL, 'uzbekistan-latest.osm.pbf');
}

export async function fetchFootprints(box: LatLonBox): Promise<string[]> {
  const index = await readFile(await fetchOnce(FOOTPRINT_INDEX, 'footprint-index-2026-11-12.csv'), 'utf8');
  const wanted = new Set(quadkeysOf(box));
  const files: string[] = [];
  for (const line of index.split('\n')) {
    const [region, quadkey, url] = line.split(',');
    if (region !== FOOTPRINT_REGION || !quadkey || !url || !wanted.has(quadkey)) continue;
    // The index names a second host of the same storage account. One host is enough to allow in a firewall.
    const { pathname } = new URL(url);
    files.push(
      await fetchOnce(FOOTPRINT_HOST + pathname.slice(1), `footprints-2026-11-12-${quadkey}.csv.gz`),
    );
  }
  return files;
}

/** curl comes with Windows, macOS and Linux and, unlike fetch, respects proxy settings. */
async function fetchOnce(url: string, name: string): Promise<string> {
  const path = join(dataDir(), name);
  if (await stat(path).catch(() => undefined)) return path;
  await mkdir(dataDir(), { recursive: true });
  console.log(`Downloading ${url}`);
  const partial = `${path}.part`;
  try {
    await run('curl', [
      '--fail',
      '--location',
      '--silent',
      '--show-error',
      '--retry',
      '3',
      '--output',
      partial,
      url,
    ]);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  await rename(partial, path);
  return path;
}
