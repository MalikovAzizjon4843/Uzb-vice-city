import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { createAudio } from '../audio';
import { createCamera } from '../camera';
import type { CityConfig } from '../contracts/city';
import type { DebugSink, GameContext, GameSystem } from '../contracts/game';
import { FIXED_DT } from '../contracts/units';
import type { TaxiLedger } from '../contracts/taxi';
import type { QualityName } from '../contracts/quality';
import type { WeatherKind } from '../contracts/weather';
import type { RaceApi } from '../contracts/race';
import type { TrafficApi } from '../contracts/traffic';
import { createHud } from '../hud';
import type { Measure } from '../picture/realPicture';
import { RealPicture } from '../picture/realPicture';
import { createRace } from '../race';
import { createTaxi } from '../taxi';
import { createTraffic } from '../traffic';
import { createVehicle } from '../vehicle';
import { createPrecipitation } from '../weather/precipitation';
import { createWeather } from '../weather/weather';
import { createWorld } from '../world';
import { FixedStepClock } from './fixedStep';
import { createPhysicsWorld, loadRapier } from './physics';
import { Quality } from './quality';

/** The debug panel hooks in here without the loop knowing about it. */
export interface FrameProbe extends DebugSink {
  frame(renderer: WebGLRenderer, now: number, cpuMs: number, quality: QualityName): void;
  /** Draws a part of the frame and takes its time on the graphics card. */
  measure(renderer: WebGLRenderer, label: string, draw: () => void): void;
  dispose(): void;
}

export interface Game {
  /** Swaps or paints the player's car where it stands. Ids are in web/src/vehicle/cars.ts and paints.ts. */
  setCar(carId: string, paint?: string): void;
  /** Distance driven on wheels since the game was opened. */
  metresDriven(): number;
  /** For the connection to the race server. */
  readonly race: RaceApi;
  /** Set its `choice` from the menu. */
  readonly quality: Quality;
  /** Stops or continues the loop and all sound. */
  setPaused(paused: boolean): void;
  dispose(): void;
}

export interface GameOptions {
  readonly probe: FrameProbe | null;
  /** Keeps one weather for the whole game. */
  readonly weather: WeatherKind | null;
  /** Keeps one hour of the day, 0..24, for the whole game. */
  readonly time: number | null;
  /** Books taxi rides. */
  readonly ledger: TaxiLedger;
  /** Another level of quality is drawn from now on. */
  readonly qualityChanged: (name: QualityName) => void;
}

export async function createGame(host: HTMLElement, city: CityConfig, { probe, weather: forced, time, ledger, qualityChanged }: GameOptions): Promise<Game> {
  // Undone in reverse order, also when creation fails half way.
  const cleanups: (() => void)[] = [];
  const dispose = (): void => {
    while (cleanups.length > 0) cleanups.pop()!();
  };

  try {
    const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    // Reset by hand once per frame, so that counters cover every render pass.
    renderer.info.autoReset = false;
    host.append(renderer.domElement);
    cleanups.push(() => {
      renderer.dispose();
      renderer.domElement.remove();
    });

    const phone = window.matchMedia('(pointer: coarse)').matches;
    const quality = new Quality(
      browserStorage(),
      phone ? { level: 'low', always: true } : { level: 'medium', always: false },
      (name) => {
        resize();
        qualityChanged(name);
      },
    );
    let paused = false;
    let drawPicture: (() => void) | null = null;
    const scene = new Scene();
    const camera = new PerspectiveCamera(60, 1, 0.1, 3000);
    const resize = (): void => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.settings.pixelRatio));
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      // A new size empties the picture, and nobody else draws it during a pause.
      if (paused) drawPicture?.();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    cleanups.push(() => observer.disconnect());
    resize();

    const rapier = await loadRapier();
    const physics = createPhysicsWorld(rapier, city.bounds);
    cleanups.push(() => physics.free());

    const debug: DebugSink = probe ?? { enabled: false, set: () => {} };
    const weather = createWeather({ forced });
    const ctx: GameContext = { city, scene, camera, renderer, rapier, physics, weather: weather.state, quality: quality.settings, debug };

    const world = await createWorld(ctx);
    cleanups.push(() => world.dispose());
    if (time !== null) world.setTimeOfDay(time);
    const measure: Measure = probe ? (label, draw) => probe.measure(renderer, label, draw) : (_label, draw) => draw();
    let picture: RealPicture | null = null;
    cleanups.push(() => picture?.dispose());
    drawPicture = () => {
      if (quality.settings.realistic) {
        picture ??= new RealPicture(renderer);
        picture.render(scene, camera, world.air, measure);
        return;
      }
      picture?.dispose();
      picture = null;
      measure('Scene', () => renderer.render(scene, camera));
    };
    const spawn = world.spawns[0];
    if (!spawn) throw new Error(`City ${city.id} has no spawn`);
    await world.loadAround(spawn.x, spawn.z);

    const vehicle = await createVehicle(ctx, { world, spawn });
    cleanups.push(() => vehicle.dispose());
    const traffic = createTraffic(ctx, { world, target: vehicle.state });
    cleanups.push(() => traffic.dispose());
    const cameraRig = createCamera(ctx, { target: vehicle.state });
    cleanups.push(() => cameraRig.dispose());
    cameraRig.snap();
    const hud = createHud(ctx, { world, target: vehicle.state });
    cleanups.push(() => hud.dispose());
    const taxi = createTaxi(ctx, { world, target: vehicle.state, map: hud.map, ledger });
    cleanups.push(() => taxi.dispose());
    const race = createRace(ctx, { world, vehicle, traffic, taxi, map: hud.map, weather });
    cleanups.push(() => race.dispose());
    const precipitation = createPrecipitation(ctx);
    cleanups.push(() => precipitation.dispose());
    // Racers sound like any other car, and there is no traffic during a race.
    const heard: TrafficApi = Object.create(traffic, { cars: { get: () => (race.rivals.length > 0 ? race.rivals : traffic.cars) } });
    const audio = createAudio(ctx, { world, target: vehicle.state, traffic: heard });
    cleanups.push(() => audio.dispose());

    // Order matters: the camera and the HUD read the pose that the vehicle has just interpolated, the HUD
    // draws what the taxi or the race has just put on the map, and rain and sound surround the camera.
    const systems: readonly GameSystem[] = [vehicle, world, traffic, cameraRig, taxi, race, hud, precipitation, audio];
    const clock = new FixedStepClock(FIXED_DT);
    let last: number | null = null;
    let metres = 0;

    const frame = (now: number): void => {
      const started = performance.now();
      const frameDt = last === null ? 0 : Math.max(0, (now - last) / 1000);
      last = now;
      for (let n = clock.advance(frameDt); n > 0; n--) {
        weather.fixedUpdate(FIXED_DT);
        for (const s of systems) s.fixedUpdate?.(FIXED_DT);
        physics.step();
        for (const s of systems) s.postPhysics?.();
        if (vehicle.state.wheelsOnGround > 1) metres += Math.abs(vehicle.state.speed) * FIXED_DT;
      }
      quality.frame(frameDt * 1000);
      const { x, z } = vehicle.state.position;
      world.setFocus(x, z);
      for (const s of systems) s.update?.(frameDt, clock.alpha);
      if (time !== null) world.setTimeOfDay(time);
      debug.set('Quality', `${quality.settings.name}${quality.choice === 'auto' ? ' (auto)' : ''}`);
      renderer.info.reset();
      drawPicture?.();
      probe?.frame(renderer, now, performance.now() - started, quality.settings.name);
    };
    renderer.setAnimationLoop(frame);
    cleanups.push(() => void renderer.setAnimationLoop(null));

    const setPaused = (next: boolean): void => {
      if (next === paused) return;
      paused = next;
      // The time of the pause must not reach the game.
      last = null;
      for (const s of systems) s.setPaused?.(paused);
      renderer.setAnimationLoop(paused ? null : frame);
    };

    return { setPaused, setCar: (carId, paint) => vehicle.setCar(carId, paint), metresDriven: () => metres, race, quality, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** Reading the property alone throws where the browser forbids it. */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
