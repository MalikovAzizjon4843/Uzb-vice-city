import { parseArgs } from 'node:util';
import { buildCity, cityBox } from './convert/buildCity';
import { fetchFootprints, fetchOsm } from './download';
import { readFootprints } from './footprints';
import { extractBox } from './osm/extract';
import { cityOutputDir, readCity } from './paths';
import { writeCity } from './writeCity';

// Usage: npm run convert -- {cityId} [--osm file.osm.pbf] [--no-footprints]
const { values, positionals } = parseArgs({
  allowPositionals: true,
  allowNegative: true,
  options: { osm: { type: 'string' }, footprints: { type: 'boolean', default: true } },
});
const [cityId] = positionals;
if (!cityId || positionals.length !== 1) throw new Error('Usage: npm run convert -- {cityId}');

const city = await readCity(cityId);
const box = cityBox(city);
const osm = await extractBox(values.osm ?? (await fetchOsm()), box);
const files = values.footprints ? await fetchFootprints(box) : [];
const footprints = (await Promise.all(files.map((f) => readFootprints(f, box)))).flat();

const { output, report } = buildCity(city, osm, footprints);
const manifest = await writeCity(cityOutputDir(city.id), output);
const total = manifest.blocks.reduce((sum, b) => sum + b.bytes, 0);
console.log(
  `${city.id}: ${manifest.blocks.length} blocks, ${(total / 1024).toFixed(0)} KB, map of ${osm.timestamp}`,
);
console.log(JSON.stringify(report, null, 2));
