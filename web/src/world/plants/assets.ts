import type { BufferGeometry, Texture } from 'three';
import { LinearFilter, LinearMipmapLinearFilter, Mesh, SRGBColorSpace, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface PlantAssets {
  /** `plane0_near`, `plane0_middle`... Positions are whole millimetres, see UNIT. */
  readonly geometries: ReadonlyMap<string, BufferGeometry>;
  readonly leaves: Texture;
  dispose(): void;
}

/** Metres in one unit of a model. */
export const UNIT = 0.001;

export async function loadPlants(): Promise<PlantAssets> {
  const path = `${import.meta.env.BASE_URL}plants/`;
  const [file, leaves] = await Promise.all([new GLTFLoader().loadAsync(`${path}plants.glb`), new TextureLoader().loadAsync(`${path}leaves.webp`)]);
  const geometries = new Map<string, BufferGeometry>();
  file.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const geometry = o.geometry as BufferGeometry;
    // Not a colour, and three.js would multiply with it.
    geometry.setAttribute('plant', geometry.getAttribute('color'));
    geometry.deleteAttribute('color');
    geometries.set(o.name, geometry);
  });
  leaves.colorSpace = SRGBColorSpace;
  leaves.flipY = false;
  leaves.magFilter = LinearFilter;
  leaves.minFilter = LinearMipmapLinearFilter;
  leaves.anisotropy = 4;
  leaves.needsUpdate = true;
  return {
    geometries, leaves,
    dispose() {
      geometries.forEach((g) => g.dispose());
      leaves.dispose();
    },
  };
}
