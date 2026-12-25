import type { Collider } from '@dimforge/rapier3d-compat';
import { blockIndexAt, blockOrigin, createProjection } from '../contracts/geo';
import type { ManifestBlock } from '../contracts/manifest';
import { blockUrl } from '../contracts/manifest';
import type { CreateWorld, LoadedBlock, RoadHit } from '../contracts/world';
import { Surface, blockKey } from '../contracts/world';
import { addColliders } from './blockColliders';
import { createBlockLoader } from './blockLoader';
import { BlockStreamer, blockDistance } from './blockStreamer';
import { BlockView } from './blockView';
import type { BlockPayload } from './build/payload';
import { SURFACE_SIZE } from './build/payload';
import { wrapHours } from './daylight';
import { loadManifest } from './loadManifest';
import { createMaterials } from './materials';
import { createPropGeometries } from './propGeometry';
import { RoadIndex } from './roadIndex';
import { createSky } from './sky';

const START_HOUR = 10;
/** Real seconds for one game hour: a whole day takes 24 minutes. */
const SECONDS_PER_HOUR = 60;
/** Time per frame for putting loaded blocks into the scene. */
const INSTALL_BUDGET_MS = 3;

interface Installed extends LoadedBlock {
  readonly view: BlockView;
  readonly colliders: readonly Collider[];
  readonly index: RoadIndex;
  readonly surface: Uint8Array;
}

export const createWorld: CreateWorld = async (ctx) => {
  const { scene, city, debug, rapier, physics, weather } = ctx;
  const manifest = await loadManifest(city.id);
  const projection = createProjection(city.center);
  const spawns = manifest?.spawns.length
    ? manifest.spawns
    : city.spawns.map((s) => ({ id: s.id, name: s.name, heading: 0, ...projection.toWorld(s) }));

  const materials = createMaterials();
  const props = createPropGeometries();
  const sky = createSky(ctx, materials.uniforms);
  const loader = createBlockLoader();
  const listeners = new Set<() => void>();
  const focus = { x: spawns[0]!.x, z: spawns[0]!.z };
  let timeOfDay = START_HOUR;
  sky.setConditions(timeOfDay, weather);

  const removeColliders = (colliders: readonly Collider[]): void => {
    for (const c of colliders) physics.removeCollider(c, false);
  };

  function* install(payload: BlockPayload): Generator<void, Installed> {
    const colliders: Collider[] = [];
    let view: BlockView | null = null;
    let done = false;
    try {
      yield* addColliders(rapier, physics, payload, colliders);
      view = new BlockView(payload, { scene, materials, props });
      yield;
      const index = new RoadIndex(payload, payload.roads);
      view.update(focus.x, focus.z);
      view.show();
      done = true;
      return { bx: payload.bx, bz: payload.bz, roads: payload.roads, points: payload.points, view, colliders, index, surface: payload.surface };
    } finally {
      if (!done) {
        view?.dispose();
        removeColliders(colliders);
      }
    }
  }

  const streamer = new BlockStreamer<ManifestBlock, BlockPayload, Installed>({
    blocks: manifest?.blocks ?? [],
    load: (block) => loader.load(blockUrl(import.meta.env.BASE_URL, city.id, block)),
    install,
    remove(block) {
      block.view.dispose();
      removeColliders(block.colliders);
    },
    changed() {
      debug.set('Blocks', `${streamer.views.size} of ${manifest?.blocks.length ?? 0}`);
      for (const listener of [...listeners]) listener();
    },
    failed: (block, error) => console.error(`Block ${blockKey(block)} did not load`, error),
  });
  if (!manifest) debug.set('Blocks', 'no manifest');

  return {
    spawns,
    loadAround: (x, z) => streamer.loadAround(x, z),
    setFocus(x, z) {
      focus.x = x;
      focus.z = z;
      streamer.setFocus(x, z);
    },
    surfaceAt(x, z) {
      const at = blockIndexAt(x, z);
      const block = streamer.views.get(blockKey(at));
      if (!block) return Surface.Ground;
      const origin = blockOrigin(at);
      return block.surface[Math.floor(z - origin.z) * SURFACE_SIZE + Math.floor(x - origin.x)] as Surface;
    },
    nearestRoad(x, z, maxDistance) {
      let best: RoadHit | null = null;
      for (const block of streamer.views.values()) {
        const limit: number = best?.distance ?? maxDistance;
        if (blockDistance(block, x, z) > limit) continue;
        best = block.index.nearest(x, z, limit) ?? best;
      }
      return best;
    },
    loadedBlocks: streamer.views,
    onBlocksChanged(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get timeOfDay() {
      return timeOfDay;
    },
    setTimeOfDay(hours) {
      timeOfDay = wrapHours(hours);
      sky.setConditions(timeOfDay, weather);
    },
    get darkness() {
      return sky.darkness;
    },
    update(frameDt) {
      timeOfDay = wrapHours(timeOfDay + frameDt / SECONDS_PER_HOUR);
      sky.follow(focus.x, focus.z);
      sky.setConditions(timeOfDay, weather);
      streamer.pump(INSTALL_BUDGET_MS);
      for (const { view } of streamer.views.values()) view.update(focus.x, focus.z);
      if (debug.enabled) {
        const minutes = Math.floor(timeOfDay * 60);
        debug.set('Time', `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`);
      }
    },
    dispose() {
      listeners.clear();
      streamer.dispose();
      loader.dispose();
      sky.dispose();
      props.dispose();
      materials.dispose();
    },
  };
};
