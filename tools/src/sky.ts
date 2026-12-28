/**
 * Makes a sky of the Ultra level from a panorama of light: npm run sky -- file.hdr name
 * Writes web/public/skies/{name}.webp and .json. Needs ffmpeg on the PATH. Add the source to docs/assets.md.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readRadiance } from './sky/radiance';
import { packSky, skyFacts, withoutSun } from './sky/skyPhoto';

const [file, name] = process.argv.slice(2);
if (!file || !name || !/^[a-z0-9-]+$/.test(name)) {
  console.error('Usage: npm run sky -- file.hdr name');
  process.exit(1);
}
const picture = withoutSun(readRadiance(readFileSync(file)));
const folder = new URL('../../web/public/skies/', import.meta.url);
mkdirSync(folder, { recursive: true });
const { rows, bytes } = packSky(picture);
const photo = fileURLToPath(new URL(`${name}.webp`, folder));
const ffmpeg = spawnSync(
  'ffmpeg',
  ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${picture.width}x${rows}`, '-i', '-', '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', photo],
  { input: bytes, stdio: ['pipe', 'inherit', 'inherit'] },
);
if (ffmpeg.error || ffmpeg.status !== 0) {
  console.error('ffmpeg could not write the photo.', ffmpeg.error?.message ?? '');
  process.exit(1);
}
const facts = skyFacts(picture);
writeFileSync(new URL(`${name}.json`, folder), `${JSON.stringify(facts)}\n`);
console.log(`${photo}: ${picture.width}x${rows}, sun at ${facts.sun.azimuth} / ${facts.sun.elevation} degrees`);
