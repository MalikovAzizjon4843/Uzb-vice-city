// Fails the build when the first load of any city could exceed 10 MB.
// Counted: the whole app (gzip) + the manifest + the nine largest blocks (gzip), the 3x3 around the player.
// The files that only the Ultra level loads have a limit of their own.
// Usage: node scripts/check-size.mjs [folder of the build]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const LIMIT = 10 * 1024 * 1024;
const ULTRA_LIMIT = 30 * 1024 * 1024;
const FIRST_BLOCKS = 9;
const dist = resolve(process.argv[2] ?? fileURLToPath(new URL('../dist/', import.meta.url)));
const citiesDir = join(dist, 'cities');
const ultraDirs = ['skies', 'plants'].map((name) => join(dist, name));

const files = (dir) =>
  statSync(dir, { throwIfNoEntry: false })
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => join(f.parentPath, f.name))
    : [];
const gzipped = (file) => gzipSync(readFileSync(file)).length;
const sum = (sizes) => sizes.reduce((a, b) => a + b, 0);
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

const app = sum(files(dist).filter((f) => !f.startsWith(citiesDir) && !ultraDirs.some((dir) => f.startsWith(dir))).map(gzipped));
const totals = [['app', app]];
if (statSync(citiesDir, { throwIfNoEntry: false })) {
  for (const city of readdirSync(citiesDir)) {
    const all = files(join(citiesDir, city));
    const blocks = all.filter((f) => f.endsWith('.bin')).map(gzipped).sort((a, b) => b - a);
    const rest = all.filter((f) => !f.endsWith('.bin')).map(gzipped);
    totals.push([`app + ${city}`, app + sum(rest) + sum(blocks.slice(0, FIRST_BLOCKS))]);
  }
}

for (const [label, bytes] of totals) console.log(`First load, ${label}: ${mb(bytes)} of ${mb(LIMIT)}`);
const ultra = sum(ultraDirs.flatMap(files).map(gzipped));
console.log(`More on the Ultra level: ${mb(ultra)} of ${mb(ULTRA_LIMIT)}`);
if (totals.some(([, bytes]) => bytes > LIMIT)) {
  console.error('First load is over the budget.');
  process.exit(1);
}
if (ultra > ULTRA_LIMIT) {
  console.error('The files of the Ultra level are over the budget.');
  process.exit(1);
}
