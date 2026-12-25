import { Color, DirectionalLight, GridHelper, HemisphereLight } from 'three';
import { createProjection } from '../contracts/geo';
import type { CreateWorld } from '../contracts/world';
import { Surface } from '../contracts/world';
import { loadManifest } from './loadManifest';

/** PLACEHOLDER for stage 1B: a grid instead of the city. It loads no blocks. */
export const createWorld: CreateWorld = async (ctx) => {
  const { scene, city, debug } = ctx;
  const manifest = await loadManifest(city.id);
  const projection = createProjection(city.center);
  const spawns =
    manifest?.spawns ??
    city.spawns.map((s) => ({ id: s.id, name: s.name, heading: 0, ...projection.toWorld(s) }));

  const grid = new GridHelper(2048, 128, 0x4b5563, 0x9ca3af);
  const sky = new HemisphereLight(0xffffff, 0x8d8d8d, 2);
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(50, 100, 30);
  scene.background = new Color(0xbfd9ea);
  scene.add(grid, sky, sun);

  let timeOfDay = 12;
  debug.set('Blocks', manifest ? `${manifest.blocks.length} in manifest, not drawn yet` : 'no manifest');

  return {
    spawns,
    loadAround: async () => {},
    setFocus: () => {},
    surfaceAt: () => Surface.Asphalt,
    nearestRoad: () => null,
    loadedBlocks: new Map(),
    onBlocksChanged: () => () => {},
    get timeOfDay() {
      return timeOfDay;
    },
    setTimeOfDay(hours) {
      timeOfDay = hours;
    },
    darkness: 0,
    dispose() {
      scene.remove(grid, sky, sun);
      grid.dispose();
    },
  };
};
