import { LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader } from 'three';

/** Written by tools/src/sky.ts next to each photo. */
interface SkyFacts {
  readonly sun: { readonly azimuth: number; readonly elevation: number };
  readonly lowest: number;
  readonly columns: number;
  readonly rows: number;
  readonly light: readonly number[];
  readonly scale: number;
}

/** A photographed sky: the picture, and a coarse one that code can read. */
export class SkyPhoto {
  readonly texture: Texture;
  readonly facts: SkyFacts;

  constructor(texture: Texture, facts: SkyFacts) {
    this.texture = texture;
    this.facts = facts;
  }

  static async load(name: string): Promise<SkyPhoto> {
    const path = `${import.meta.env.BASE_URL}skies/${name}`;
    const answer = fetch(`${path}.json`).then((r) => {
      if (!r.ok) throw new Error(`${path}.json: ${r.status}`);
      return r.json() as Promise<SkyFacts>;
    });
    const [facts, texture] = await Promise.all([answer, new TextureLoader().loadAsync(`${path}.webp`)]);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    return new SkyPhoto(texture, facts);
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Light on a surface from the coarse sky, three numbers. The normal is in the frame of the photo: x at azimuth 0, y up. */
export function lightOn({ columns, rows, light }: Pick<SkyFacts, 'columns' | 'rows' | 'light'>, nx: number, ny: number, nz: number): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  const high = Math.PI / 2 / rows, wide = (2 * Math.PI) / columns;
  for (let row = 0; row < rows; row++) {
    const elevation = Math.PI / 2 - (row + 0.5) * high, flat = Math.cos(elevation), up = Math.sin(elevation);
    for (let column = 0; column < columns; column++) {
      const azimuth = (column + 0.5) * wide;
      const facing = nx * flat * Math.cos(azimuth) + ny * up + nz * flat * Math.sin(azimuth);
      if (facing <= 0) continue;
      const share = facing * flat * high * wide, at = (row * columns + column) * 3;
      for (let c = 0; c < 3; c++) sum[c]! += light[at + c]! * share;
    }
  }
  return sum;
}
