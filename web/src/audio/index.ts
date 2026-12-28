import { Vector3 } from 'three';
import type { GameContext, GameSystem } from '../contracts/game';
import { headingOf } from '../contracts/geo';
import type { TrafficApi } from '../contracts/traffic';
import type { VehicleState } from '../contracts/vehicle';
import type { WorldApi } from '../contracts/world';
import { impactStrength, mixSound } from './mix';
import { createSoundButton } from './soundButton';
import { Soundscape, createSampleBank } from './soundscape';
import { createTrafficSound } from './trafficSound';

/** Browsers allow sound only after one of these. */
const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const;
/** Two hits closer together than this are one, seconds. */
const CRASH_PAUSE = 0.18;
const ACCELERATION_RATE = 9;

/** All sound of the game. Reads the state of the others and changes nothing. */
export function createAudio(
  ctx: GameContext,
  { world, target, traffic }: { readonly world: WorldApi; readonly target: VehicleState; readonly traffic: TrafficApi | null },
): GameSystem {
  const listeners = new AbortController();
  const { signal } = listeners;
  const bank = createSampleBank();
  let output: { readonly audio: AudioContext; readonly scene: Soundscape } | null = null;

  let paused = false;

  /** Without frames the last engine note would sound for ever: a hidden page draws none, and neither does a pause. */
  const sync = (): void => {
    if (!output) return;
    const audible = button.on && !paused && !document.hidden;
    output.scene.setVolume(audible ? 1 : 0);
    // Fails when the browser still waits for a gesture; the next gesture tries again.
    void (audible ? output.audio.resume() : output.audio.suspend()).catch(() => {});
  };
  const button = createSoundButton(ctx.renderer.domElement.parentElement ?? document.body, () => {
    start();
    sync();
  });
  const start = (): void => {
    if (output || !button.on) return;
    const audio = new AudioContext({ latencyHint: 'interactive' });
    output = { audio, scene: new Soundscape(audio, bank) };
  };
  const onGesture = (): void => {
    if (output?.audio.state === 'running') return;
    // The tap that ends a pause gets here before the pause has ended. Phones want the sound made during a tap.
    start();
    sync();
  };
  for (const type of GESTURES) window.addEventListener(type, onGesture, { signal, capture: true, passive: true });
  document.addEventListener('visibilitychange', sync, { signal });

  const trafficSound = traffic && createTrafficSound(traffic, () => (output?.audio.state === 'running' ? output.scene : null));
  const view = new Vector3();
  let resets = target.resets;
  const lastVelocity = target.velocity.clone();
  const difference = new Vector3();
  let lastSpeed = target.speed;
  let acceleration = 0;
  let strikes = ctx.weather.strikes;
  let bumps = target.bumps;
  let sinceCrash = CRASH_PAUSE;

  return {
    // Runs after the vehicle and the camera, whose poses are new in every frame.
    update(frameDt) {
      if (frameDt <= 0) return;
      const { position, velocity } = target;
      const { weather } = ctx;
      const wasReset = target.resets !== resets;
      resets = target.resets;
      const change = difference.subVectors(velocity, lastVelocity).length();
      const hit = wasReset ? 0 : impactStrength(change, frameDt);
      const rate = wasReset || hit > 0 ? 0 : (target.speed - lastSpeed) / frameDt;
      acceleration += (rate * Math.sign(target.speed || 1) - acceleration) * (1 - Math.exp(-ACCELERATION_RATE * frameDt));
      lastVelocity.copy(velocity);
      lastSpeed = target.speed;
      sinceCrash += frameDt;
      const struck = weather.strikes !== strikes;
      strikes = weather.strikes;
      const bumped = target.bumps !== bumps;
      bumps = target.bumps;

      ctx.debug.set('Sound', !button.on ? 'off' : (output?.audio.state ?? 'waits for a key'));
      if (output?.audio.state !== 'running') return;
      const { heading } = target;
      output.scene.apply(
        mixSound({
          rpm: target.rpm,
          speed: Math.abs(target.speed),
          acceleration,
          slip: Math.abs(velocity.x * Math.cos(heading) + velocity.z * Math.sin(heading)),
          onGround: target.wheelsOnGround > 1,
          surface: world.surfaceAt(position.x, position.z),
          rain: weather.rain,
          wetness: weather.wetness,
          dust: weather.dust,
          darkness: world.darkness,
        }),
      );
      if (trafficSound) {
        ctx.camera.getWorldDirection(view);
        const { x, z } = ctx.camera.position;
        trafficSound.update(output.scene, { x, z, heading: headingOf(view.x, view.z) });
      }
      if (hit > 0 && sinceCrash > CRASH_PAUSE) {
        output.scene.crash(hit);
        sinceCrash = 0;
      }
      if (bumped) output.scene.bump(target.bumpStrength);
      if (struck) output.scene.thunder(weather.strikeDistance);
    },
    setPaused(next) {
      paused = next;
      sync();
    },
    dispose() {
      listeners.abort();
      button.dispose();
      trafficSound?.dispose();
      output?.scene.dispose();
      void output?.audio.close();
      output = null;
    },
  };
}
