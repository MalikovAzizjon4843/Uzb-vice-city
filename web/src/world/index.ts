import type { Collider } from '@dimforge/rapier3d-compat';
import { blockIndexAt, blockOrigin, createProjection } from '../contracts/geo';
import type { ManifestBlock } from '../contracts/manifest';
import { blockUrl } from '../contracts/manifest';
import type { CreateWorld, LoadedBlock, RoadHit, WetGround } from '../contracts/world';
import { Surface, blockKey } from '../contracts/world';
import type { TreeCollider } from './blockColliders';
import { addColliders, thinTrees } from './blockColliders';
import { landmarksOf } from '../config/cities';
import { createBlockLoader } from './blockLoader';
import { BlockStreamer, blockDistance } from './blockStreamer';
import { BlockView } from './blockView';
import type { BlockPayload } from './build/payload';
import { SURFACE_SIZE } from './build/payload';
import { wrapHours } from './daylight';
import { replacedBy } from './landmarks/buildLandmark';
import { LandmarkField } from './landmarks/landmarkField';
import { loadManifest } from './loadManifest';
import { createMaterials } from './materials';
import { PropField } from './propField';
import type { FloraBatch } from './build/flora';
import type { Plants } from './plants';
import { createPropGeometries } from './propGeometry';
import { SkyReflections } from './reflections';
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
  readonly light: Uint8Array<ArrayBuffer>;
  readonly trees: readonly TreeCollider[];
  /** Everything that may grow, for plants/. */
  readonly flora: readonly FloraBatch[];
}

export const createWorld: CreateWorld = async (ctx) => {
  const { scene, city, debug, rapier, physics, weather, quality } = ctx;
  const manifest = await loadManifest(city.id);
  const projection = createProjection(city.center);
  const spawns = manifest?.spawns.length
    ? manifest.spawns
    : city.spawns.map((s) => ({ id: s.id, name: s.name, heading: 0, ...projection.toWorld(s) }));

  const materials = createMaterials();
  const models = createPropGeometries();
  const field = new PropField(scene, materials, models);
  const sky = createSky(ctx, materials);
  const landmarks = landmarksOf(city.id);
  const famous = new LandmarkField(ctx, materials, landmarks, projection);
  const loader = createBlockLoader(replacedBy(landmarks, projection));
  const listeners = new Set<() => void>();
  const focus = { x: spawns[0]!.x, z: spawns[0]!.z };
  let timeOfDay = START_HOUR;
  let treeShare = quality.trees;
  const reflections = new SkyReflections(ctx.renderer);
  let realistic = false;
  /** Of the Ultra level, once its files have arrived. */
  let plants: Plants | null = null;
  let plantsLoading = false, gone = false;
  const showPlants = async (): Promise<void> => {
    if (plantsLoading || plants) return;
    plantsLoading = true;
    try {
      const make = await (await import('./plants')).Plants.load(scene, ctx.renderer, { ...materials.uniforms }, reflections.texture);
      if (gone || !realistic) return;
      plants = make();
      for (const { view, bx, bz, flora } of streamer.views.values()) plants.field.add(view, { bx, bz }, flora);
    } catch (error) {
      // The trees of the lower levels stay. Choosing Ultra again tries once more.
      console.warn('The plants did not load', error);
    } finally {
      plantsLoading = false;
    }
  };
  /** Everything that differs on the Ultra level. */
  const setRealistic = (next: boolean): void => {
    realistic = next;
    sky.setRealistic(next);
    sky.setConditions(timeOfDay, weather);
    reflections.real = sky.real;
    reflections.paint(sky.surroundings);
    materials.setRealistic(next, scene, ctx.renderer, reflections.texture);
    if (next) void showPlants();
    else {
      plants?.dispose();
      plants = null;
    }
  };
  setRealistic(quality.realistic);

  const wetGround: WetGround = {
    get wetness() {
      return weather.wetness;
    },
    get darkness() {
      return sky.darkness;
    },
    whileMirrored: (draw) => (plants ? plants.asPhotos(draw) : draw()),
    mirror: (picture, screen, share) => materials.setMirror(picture, screen, share),
  };

  const removeColliders = (colliders: readonly Collider[]): void => {
    for (const c of colliders) physics.removeCollider(c, false);
  };

  function* install(payload: BlockPayload): Generator<void, Installed> {
    const colliders: Collider[] = [];
    const trees: TreeCollider[] = [];
    let view: BlockView | null = null;
    let done = false;
    try {
      yield* addColliders(rapier, physics, payload, colliders, trees);
      thinTrees(trees, treeShare);
      view = new BlockView(payload, { scene, materials });
      yield;
      const index = new RoadIndex(payload, payload.roads);
      view.update(focus.x, focus.z);
      view.show();
      field.add(view, payload, payload.props);
      const grows = [...payload.props, ...payload.flora];
      plants?.field.add(view, payload, grows);
      materials.light.add(payload, streamer.views.values());
      done = true;
      const { bx, bz, roads, points, surface, light } = payload;
      return { bx, bz, roads, points, view, colliders, index, surface, light, trees, flora: grows };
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
      field.remove(block.view);
      plants?.field.remove(block.view);
      block.view.dispose();
      removeColliders(block.colliders);
    },
    changed() {
      plants?.groundChanged();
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
    landmarks: landmarks.map((l) => ({ id: l.id, name: l.name, icon: l.icon, ...projection.toWorld(l) })),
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
    reflections: reflections.texture,
    get air() {
      return sky.real?.air ?? null;
    },
    get roadPaint() {
      return realistic ? materials.asphalt : null;
    },
    get wetGround() {
      return realistic ? wetGround : null;
    },
    update(frameDt) {
      if (realistic !== quality.realistic) setRealistic(quality.realistic);
      timeOfDay = wrapHours(timeOfDay + frameDt / SECONDS_PER_HOUR);
      sky.setConditions(timeOfDay, weather);
      reflections.update(frameDt, sky.surroundings);
      materials.uniforms.uTime.value = (materials.uniforms.uTime.value + frameDt) % 600;
      streamer.pump(INSTALL_BUDGET_MS);
      for (const { view } of streamer.views.values()) view.update(focus.x, focus.z);
      famous.update(focus.x, focus.z);
      if (treeShare !== quality.trees) {
        treeShare = quality.trees;
        for (const { trees } of streamer.views.values()) thinTrees(trees, treeShare);
      }
      field.update(ctx.camera, focus.x, focus.z, { trees: treeShare, distance: quality.propDistance, shadows: quality.propShadows, hideTrees: plants !== null });
      plants?.update(frameDt, ctx.camera, weather, quality.propShadows);
      sky.setShadows(quality.shadowMap, quality.shadowRadius);
      if (debug.enabled) {
        const minutes = Math.floor(timeOfDay * 60);
        debug.set('Time', `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`);
      }
    },
    dispose() {
      listeners.clear();
      streamer.dispose();
      loader.dispose();
      reflections.dispose();
      sky.dispose();
      field.dispose();
      gone = true;
      plants?.dispose();
      famous.dispose();
      models.dispose();
      materials.dispose();
    },
  };
};
