import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import type { Footprint } from './convert/buildCity';
import type { LatLonBox } from './osm/types';

/** The dataset is cut into map tiles of this zoom level. */
const TILE_ZOOM = 9;
const FIRST_POSITION = /"coordinates":\s*\[\[\[\s*(-?[\d.]+),\s*(-?[\d.]+)/;

/** Reads one tile: gzip, one GeoJSON polygon per line. Keeps outlines that start inside the box. */
export async function readFootprints(path: string, box: LatLonBox): Promise<Footprint[]> {
  const input = createReadStream(path);
  const unzipped = createGunzip();
  input.on('error', (error) => unzipped.destroy(error));
  const out: Footprint[] = [];
  for await (const line of createInterface({ input: input.pipe(unzipped), crlfDelay: Infinity })) {
    // A tile has a million lines and a city needs a few thousand, so most are rejected unparsed.
    const first = FIRST_POSITION.exec(line);
    if (!first) continue;
    const lon = Number(first[1]);
    const lat = Number(first[2]);
    if (lat < box.south || lat > box.north || lon < box.west || lon > box.east) continue;
    const feature = JSON.parse(line) as { geometry: { type: string; coordinates: [number, number][][] } };
    if (feature.geometry.type !== 'Polygon') continue;
    out.push(feature.geometry.coordinates.map((ring) => ring.map(([x, y]) => ({ lat: y, lon: x }))));
  }
  return out;
}

/** Bing quadkeys of the tiles that a box touches. */
export function quadkeysOf(box: LatLonBox): string[] {
  const n = 2 ** TILE_ZOOM;
  const column = (lon: number): number => Math.floor(((lon + 180) / 360) * n);
  const row = (lat: number): number =>
    Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  const out: string[] = [];
  for (let y = row(box.north); y <= row(box.south); y++) {
    for (let x = column(box.west); x <= column(box.east); x++) {
      let key = '';
      for (let i = TILE_ZOOM - 1; i >= 0; i--) key += ((x >> i) & 1) + 2 * ((y >> i) & 1);
      out.push(key);
    }
  }
  return out;
}
