import type { TrafficApi, TrafficCar } from '../contracts/traffic';
import type { Listener } from './hearing';
import { assignVoices, hear } from './hearing';
import { ENGINE_LOOP_RPM } from './mix';
import type { PassingSound, Soundscape } from './soundscape';
import { PASSING_VOICES } from './soundscape';

/** Metres */
const ENGINE_REACH = 75;
const REACH = { horn: 160, crash: 180, scream: 90 };
const SOUND_SPEED = 340;
/** Speed that one gear covers, m/s. */
const GEAR_SPAN = 7;

/** rpm of a car that the traffic system moves without an engine. */
export function passingRpm(speed: number): number {
  const v = Math.abs(speed);
  return 900 + 60 * v + 1100 * ((v % GEAR_SPAN) / GEAR_SPAN);
}

export interface TrafficSound {
  update(scene: Soundscape, listener: Listener): void;
  dispose(): void;
}

/** Engines that drive by, horns, crashes and screams. */
export function createTrafficSound(traffic: TrafficApi, output: () => Soundscape | null): TrafficSound {
  const voices: (TrafficCar | null)[] = Array.from({ length: PASSING_VOICES }, () => null);
  const sounds: PassingSound[] = voices.map(() => ({ gain: 0, pan: 0, rate: 0.3 }));
  let ears: Listener = { x: 0, z: 0, heading: 0 };
  const unsubscribe = traffic.onEvent(({ kind, x, z, strength }) => {
    const { gain, pan } = hear(ears, x, z, REACH[kind]);
    // A horn right next to the car is loud, but not four times as loud as one across the street.
    output()?.shout(kind, Math.sqrt(gain) * strength, pan);
  });
  return {
    update(scene, listener) {
      ears = listener;
      assignVoices(voices, traffic.cars, listener, ENGINE_REACH);
      voices.forEach((car, i) => {
        const sound = sounds[i]!;
        // A voice without a car fades out where the car was last heard.
        if (!car) return void (sound.gain = 0);
        Object.assign(sound, hear(listener, car.x, car.z, ENGINE_REACH));
        const dx = car.x - listener.x;
        const dz = car.z - listener.z;
        const away = ((dx * Math.sin(car.heading) - dz * Math.cos(car.heading)) / Math.max(3, Math.hypot(dx, dz))) * car.speed;
        // Voices differ a little, so that two cars side by side do not sound like one.
        const kind = 0.9 + 0.06 * i;
        sound.rate = (kind * (passingRpm(car.speed) / ENGINE_LOOP_RPM)) / (1 + away / SOUND_SPEED);
      });
      scene.passing(sounds);
    },
    dispose: unsubscribe,
  };
}
