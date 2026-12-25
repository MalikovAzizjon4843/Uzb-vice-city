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
/** The car was put somewhere else when it moved this much farther than its speed allows, metres. */
const JUMP = 1.5;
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

  /** A hidden page draws no frames, so its last engine note would sound for ever. */
  const sync = (): void => {
    if (!output) return;
    const audible = button.on && !document.hidden;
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
    start();
    sync();
  };
  for (const type of GESTURES) window.addEventListener(type, onGesture, { signal, capture: true, passive: true });
  document.addEventListener('visibilitychange', sync, { signal });

  const trafficSound = traffic && createTrafficSound(traffic, () => (output?.audio.state === 'running' ? output.scene : null));
  const view = new Vector3();
  const lastPosition = target.position.clone();
  const lastVelocity = target.velocity.clone();
  const moved = new Vector3();
  let lastSpeed = target.speed;
  let acceleration = 0;
  let strikes = ctx.weather.strikes;
  let sinceCrash = CRASH_PAUSE;

  return {
    // Runs after the vehicle and the camera, whose poses are new in every frame.
    update(frameDt) {
      if (frameDt <= 0) return;
      const { position, velocity } = target;
      const { weather } = ctx;
      moved.subVectors(position, lastPosition);
      const jumped = moved.length() > Math.max(lastVelocity.length(), velocity.length()) * (frameDt + 0.04) + JUMP;
      const change = moved.subVectors(velocity, lastVelocity).length();
      const hit = jumped ? 0 : impactStrength(change, frameDt);
      const rate = jumped || hit > 0 ? 0 : (target.speed - lastSpeed) / frameDt;
      acceleration += (rate * Math.sign(target.speed || 1) - acceleration) * (1 - Math.exp(-ACCELERATION_RATE * frameDt));
      lastPosition.copy(position);
      lastVelocity.copy(velocity);
      lastSpeed = target.speed;
      sinceCrash += frameDt;
      const struck = weather.strikes !== strikes;
      strikes = weather.strikes;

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
      if (struck) output.scene.thunder(weather.strikeDistance);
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
