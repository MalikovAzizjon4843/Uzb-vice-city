/** A picture of light: three floats per pixel, linear, from the top row down. */
export interface LightPicture {
  readonly width: number;
  readonly height: number;
  readonly rgb: Float32Array;
}

/** Reads a Radiance .hdr file with run-length encoded rows, the kind that Poly Haven gives. */
export function readRadiance(file: Uint8Array): LightPicture {
  let at = 0;
  const line = (): string => {
    const end = file.indexOf(10, at);
    if (end < 0) throw new Error('The header of the .hdr file does not end');
    const text = String.fromCharCode(...file.subarray(at, end));
    at = end + 1;
    return text;
  };
  if (!line().startsWith('#?')) throw new Error('Not a Radiance .hdr file');
  while (line() !== '');
  const size = /^-Y (\d+) \+X (\d+)$/.exec(line());
  if (!size) throw new Error('Only .hdr files that begin top left are supported');
  const height = Number(size[1]), width = Number(size[2]);

  const rgb = new Float32Array(width * height * 3);
  const row = new Uint8Array(width * 4);
  for (let y = 0; y < height; y++) {
    if (file[at] !== 2 || file[at + 1] !== 2 || file[at + 2]! * 256 + file[at + 3]! !== width) throw new Error('Only run-length encoded .hdr files are supported');
    at += 4;
    // Red, green, blue and exponent one after another.
    for (let i = 0; i < row.length; ) {
      const count = file[at++]!;
      if (count > 128) {
        row.fill(file[at++]!, i, i + count - 128);
        i += count - 128;
      } else {
        row.set(file.subarray(at, at + count), i);
        at += count;
        i += count;
      }
    }
    for (let x = 0; x < width; x++) {
      const scale = 2 ** (row[x + 3 * width]! - 136);
      for (let c = 0; c < 3; c++) rgb[(y * width + x) * 3 + c] = row[x + c * width]! * scale;
    }
  }
  return { width, height, rgb };
}
