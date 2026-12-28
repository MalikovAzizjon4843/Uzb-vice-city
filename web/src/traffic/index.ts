import type { Collider } from '@dimforge/rapier3d-compat';
import { Frustum, Matrix4, Vector3 } from 'three';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import type { CreateTraffic, TrafficEvent } from '../contracts/traffic';
import { CarBodies } from './carBodies';
import type { PlayerBox } from './carBodies';
import { CarView } from './carView';
import type { Car, Obstacle } from './cars';
import { CarSim } from './cars';
import { CAR_TYPES } from './carTypes';
import type { Limits } from './population';
import { Population } from './population';
import { createRandom } from './random';
import type { Arm } from './roadGraph';
import { RoadGraph, hasTraffic } from './roadGraph';
import { SignalView } from './signalView';
import type { Crosswalk } from './walkPaths';
import { Pavements, crosswalkOf } from './walkPaths';
import type { WalkerSurroundings } from './walkers';
import { WalkerSim } from './walkers';
import { WalkerView } from './walkerView';

const FULL: Limits = { cars: 64, walkers: 80 };
/** Phones have less of everything. */
const TOUCH: Limits = { cars: 36, walkers: 44 };
/** The size of the player's car, which is the same for every car so far. */
const PLAYER = { halfLength: 2.15, halfWidth: 0.9 };
/** Cars this close to a place where the player suddenly appears make room for them. */
const LANDING = 9;
/** Headlights are on when it is darker than this, or the air thicker (metres of visibility). */
const LIGHTS_DARKNESS = 0.35;
const LIGHTS_VISIBILITY = 600;

export const createTraffic: CreateTraffic = (ctx, { world, target }) => {
  const seed = (Math.random() * 2 ** 32) >>> 0;
  const random = createRandom(seed);
  const most = window.matchMedia('(pointer: coarse)').matches ? TOUCH : FULL;
  // The number that may be there now follows the level of quality.
  const limits: Limits = {
    get cars() {
      return Math.round(most.cars * ctx.quality.cars);
    },
    get walkers() {
      return Math.round(most.walkers * ctx.quality.walkers);
    },
  };
  const listeners = new Set<(event: TrafficEvent) => void>();
  const emit = (event: TrafficEvent): void => {
    for (const listener of [...listeners]) listener(event);
  };

  const graph = new RoadGraph();
  const pavements = new Pavements();
  const cars = new CarSim(random, emit, seed);
  const walkers = new WalkerSim(random, pavements, emit);
  const bodies = new CarBodies(ctx.rapier, ctx.physics, cars, emit);
  const population = new Population(graph, cars, walkers, pavements, limits, random);
  const carView = new CarView(ctx.scene, most.cars, world.reflections);
  const walkerView = new WalkerView(ctx.scene, most.walkers);
  const signalView = new SignalView(ctx.scene, ctx.rapier, ctx.physics, world);

  const refresh = (): void => {
    if (graph.update(world.loadedBlocks.values())) pavements.clear();
  };
  const unsubscribe = world.onBlocksChanged(refresh);
  refresh();

  let time = 0;
  let resets = -1;
  let active = true;
  const frustum = new Frustum();
  const view = new Matrix4();
  const corner = new Vector3();
  const eye = new Vector3();
  const ray = new ctx.rapier.Ray({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 });
  const walls = collisionGroups(CollisionGroup.Pedestrian, CollisionGroup.Building);

  const player: { -readonly [K in keyof PlayerBox]: PlayerBox[K] } = { x: 0, z: 0, heading: 0, vx: 0, vz: 0, ...PLAYER };
  const obstacles: Obstacle[] = [];
  const around: { -readonly [K in keyof WalkerSurroundings]: WalkerSurroundings[K] } = {
    time, player, playerBox: player, obstacles, cars: cars.cars, weather: ctx.weather,
    isVisible: (x, z) => frustum.containsPoint(corner.set(x, 1, z)),
    isWalled(ax, az, bx, bz) {
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.01) return false;
      ray.origin = { x: ax, y: 1, z: az };
      ray.dir = { x: (bx - ax) / length, y: 0, z: (bz - az) / length };
      const hit: { collider: Collider } | null = ctx.physics.castRay(ray, length, true, undefined, walls);
      return hit !== null;
    },
    isOnRoad(x, z) {
      const hit = world.nearestRoad(x, z, 15);
      return hit !== null && hasTraffic(hit.road) && hit.distance < hit.road.width / 2 - 0.2;
    },
  };

  /** Everything that drivers must not touch, as circles. */
  const collectObstacles = (): void => {
    obstacles.length = 0;
    obstacles.push(...walkers.obstacles());
    const long = (x: number, z: number, heading: number, halfLength: number, radius: number, vx: number, vz: number): void => {
      const reach = halfLength - radius;
      for (const k of [-1, 0, 1]) {
        obstacles.push({ x: x + Math.sin(heading) * reach * k, z: z - Math.cos(heading) * reach * k, radius, vx, vz });
      }
    };
    long(player.x, player.z, player.heading, player.halfLength, player.halfWidth, player.vx, player.vz);
    for (const c of cars.cars) {
      if (c.mode !== 'loose') continue;
      const { halfLength, halfWidth } = CAR_TYPES[c.type]!;
      long(c.x, c.z, c.heading, halfLength, halfWidth, 0, 0);
    }
  };

  const crosswalk = (arm: Arm): Crosswalk | null => crosswalkOf(arm);

  return {
    cars: cars.cars,
    walkers: walkers.walkers,
    onEvent(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setActive(next) {
      if (active === next) return;
      active = next;
      // Everything appears again as after a start, also in plain sight.
      resets = -1;
      if (active) return;
      for (const car of [...cars.cars]) cars.remove(car);
      for (const walker of [...walkers.walkers]) walkers.remove(walker);
    },
    fixedUpdate(dt) {
      time += dt;
      around.time = time;
      Object.assign(player, {
        x: target.position.x, z: target.position.z, heading: target.heading, vx: target.velocity.x, vz: target.velocity.z,
      });
      const settled = resets === target.resets;
      if (!settled) {
        resets = target.resets;
        const close = (c: Car): boolean => Math.hypot(c.x - player.x, c.z - player.z) < LANDING;
        for (const car of cars.cars.filter(close)) cars.remove(car);
      }
      if (active) population.step(around, world.timeOfDay, ctx.weather, settled);
      collectObstacles();
      cars.step(dt, around);
      walkers.step(dt, around);
      bodies.beforeStep(player, dt);
    },
    postPhysics() {
      bodies.afterStep();
    },
    update(_frameDt, alpha) {
      ctx.camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(view.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse));
      carView.update(cars.cars, {
        alpha, time, frustum, eye: ctx.camera.getWorldPosition(eye), detail: ctx.quality.propDistance,
        lit: world.darkness > LIGHTS_DARKNESS || ctx.weather.visibility < LIGHTS_VISIBILITY,
      });
      walkerView.update(walkers.walkers, alpha);
      signalView.update(graph, crosswalk, target.position.x, target.position.z, time);
      if (ctx.debug.enabled) ctx.debug.set('Traffic', `${cars.cars.length} cars, ${walkers.walkers.length} people`);
    },
    dispose() {
      unsubscribe();
      listeners.clear();
      bodies.dispose();
      carView.dispose();
      walkerView.dispose();
      signalView.dispose();
    },
  };
};
