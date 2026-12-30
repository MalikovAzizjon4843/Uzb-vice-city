import { Quaternion, Vector3 } from 'three';
import { headingOf } from '../contracts/geo';
import type { CreateVehicle, DriveInput, DriveInputSource } from '../contracts/vehicle';
import { FIXED_DT } from '../contracts/units';
import type { Surface } from '../contracts/world';
import type { CarModel } from './carModel';
import { createCarModel } from './carModel';
import { CarPhysics } from './carPhysics';
import type { Car } from './cars';
import { findCar } from './cars';
import { createPlayerInput } from './input/playerInput';
import { BodyMotion, KerbSense, TurnSignal } from './motion';
import { isPaintId, paintColor } from './paints';
import type { Placement } from './roadReturn';
import { findReturn } from './roadReturn';

/** How far to look for a road when the player asks to return to one, metres. */
const ROAD_SEARCH = 400;
/** A car on its side or roof goes back on the road by itself after this many seconds. */
const FLIPPED_LIMIT = 2.5;
/** Headlights come on when it is darker than this, or when the air is thicker (metres of visibility). */
const LIGHTS_DARKNESS = 0.35;
const LIGHTS_VISIBILITY = 600;
/** How fast the measured acceleration follows the real one, 1/s. */
const ACCELERATION_RATE = 14;
/** What a held car gets instead of the player's input. */
const STAND: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: true };

export const createVehicle: CreateVehicle = async (ctx, { world, spawn, carId }) => {
  const colorOf = (car: Car): number => (isPaintId(paint) ? paintColor(paint) : car.spec.body.paint);
  const build = (next: Car): { car: CarPhysics; model: CarModel } => {
    const { spec } = next;
    const model = createCarModel(next, { paint: colorOf(next), reflections: world.reflections });
    ctx.scene.add(model.root);
    return { car: new CarPhysics(ctx.rapier, ctx.physics, spec, (x, z): Surface => world.surfaceAt(x, z)), model };
  };
  let paint: string | undefined;
  let chosen = findCar(carId);
  let { car, model } = build(chosen);

  const state = {
    position: new Vector3(),
    quaternion: new Quaternion(),
    velocity: new Vector3(),
    speed: 0,
    heading: 0,
    gear: 0,
    rpm: 0,
    steerAngle: 0,
    wheelsOnGround: 0,
    resets: 0,
    bonnetView: bonnetView(chosen, new Vector3()),
    roofTop: roofTop(chosen, new Vector3()),
    bumps: 0,
    bumpStrength: 0,
  };
  const pose = {
    steerAngle: 0,
    wheels: car.wheels.map(({ x, y, z }) => ({ x, y, z, spin: 0 })),
    braking: false,
    reversing: false,
    lights: false,
    left: false,
    right: false,
    pitch: 0,
    roll: 0,
    heave: 0,
    deepPaint: false,
  };
  const motion = new BodyMotion();
  const signal = new TurnSignal();
  const kerbs = new KerbSense(world);
  const wheelAt = new Vector3();
  let lastSpeed = 0;
  let acceleration = 0;
  let previous = snapshot();
  let current = snapshot();
  let start: Placement = spawn;
  let flippedFor = 0;

  const readCar = (into: Snapshot): void => {
    into.position.copy(car.body.translation());
    into.quaternion.copy(car.body.rotation());
    into.steerAngle = car.steerAngle;
    car.wheels.forEach((w, i) => {
      into.wheelY[i] = w.y;
      into.wheelSpin[i] = w.spin;
    });
  };

  const show = (alpha: number): void => {
    state.position.lerpVectors(previous.position, current.position, alpha);
    state.quaternion.slerpQuaternions(previous.quaternion, current.quaternion, alpha);
    state.velocity.copy(car.body.linvel());
    state.speed = car.speed;
    const { x, y, z, w } = state.quaternion;
    // The forward axis (0, 0, -1) turned by the quaternion, seen from above.
    state.heading = headingOf(-2 * (x * z + w * y), 2 * (x * x + y * y) - 1);
    state.gear = car.idle ? 0 : car.drivetrain.gear;
    state.rpm = car.drivetrain.rpm;
    state.steerAngle = mix(previous.steerAngle, current.steerAngle, alpha);
    state.wheelsOnGround = car.wheelsOnGround;

    pose.steerAngle = state.steerAngle;
    pose.wheels.forEach((wheel, i) => {
      wheel.y = mix(previous.wheelY[i]!, current.wheelY[i]!, alpha) + motion.lift(i);
      wheel.spin = mix(previous.wheelSpin[i]!, current.wheelSpin[i]!, alpha);
    });
    pose.braking = car.braking;
    pose.reversing = car.drivetrain.gear === -1 && !car.idle;
    pose.left = signal.shines(-1);
    pose.right = signal.shines(1);
    pose.pitch = motion.pitch;
    pose.roll = motion.roll;
    pose.heave = motion.heave;
    pose.deepPaint = ctx.quality.realistic;
    pose.lights = world.darkness > LIGHTS_DARKNESS || ctx.weather.visibility < LIGHTS_VISIBILITY;
    model.root.position.copy(state.position);
    model.root.quaternion.copy(state.quaternion);
    model.apply(pose);
    // The sign on the roof and the bonnet camera ride on the body.
    model.body.updateMatrix();
    roofTop(chosen, state.roofTop).applyMatrix4(model.body.matrix);
    bonnetView(chosen, state.bonnetView).y += motion.heave;
  };

  const reset = (at: Placement): void => {
    start = at;
    car.reset(at.x, at.z, at.heading);
    flippedFor = 0;
    state.resets++;
    motion.reset();
    signal.reset();
    kerbs.reset();
    lastSpeed = acceleration = 0;
    readCar(previous);
    readCar(current);
    show(0);
  };
  reset(spawn);

  const isFree = (at: Placement): boolean => car.isFree(at.x, at.z, at.heading);
  let held = false;
  const returnToRoad = (): void => {
    if (held) return;
    const { x, z } = current.position;
    reset(findReturn((...at) => world.nearestRoad(...at), x, z, state.heading, ROAD_SEARCH, isFree) ?? start);
  };

  const player = createPlayerInput(ctx.renderer.domElement.parentElement ?? document.body, returnToRoad);
  let input: DriveInputSource = player;

  return {
    state,
    reset,
    setCar(id, nextPaint) {
      const next = findCar(id);
      paint = nextPaint;
      if (next === chosen) return model.setPaint(colorOf(next));
      const here = { x: current.position.x, z: current.position.z, heading: state.heading };
      model.dispose();
      car.dispose();
      chosen = next;
      ({ car, model } = build(next));
      pose.wheels = car.wheels.map(({ x, y, z }) => ({ x, y, z, spin: 0 }));
      // A longer car may not fit where the shorter one stood.
      if (isFree(here)) reset(here);
      else returnToRoad();
    },
    hold(next) {
      held = next;
    },
    setInput(source) {
      // The player's keys and buttons must not touch a car that something else drives.
      if (source !== player) player.dispose();
      input = source;
    },
    fixedUpdate(dt) {
      flippedFor = car.uprightness < 0.4 && Math.abs(car.speed) < 3 ? flippedFor + dt : 0;
      if (flippedFor > FLIPPED_LIMIT || current.position.y < -5) returnToRoad();
      car.weatherGrip = ctx.weather.grip;
      car.step(dt, held ? STAND : input.sample());
    },
    postPhysics() {
      car.afterStep();
      [previous, current] = [current, previous];
      readCar(current);
      acceleration += ((car.speed - lastSpeed) / FIXED_DT - acceleration) * (1 - Math.exp(-ACCELERATION_RATE * FIXED_DT));
      lastSpeed = car.speed;
      if (car.wheelsOnGround < 2) return;
      car.wheels.forEach((w, i) => {
        const { x, z } = wheelAt.set(w.x, 0, w.z).applyQuaternion(current.quaternion).add(current.position);
        const strength = kerbs.step(i, x, z, car.speed, FIXED_DT);
        if (strength === 0) return;
        motion.bump(i, strength);
        state.bumps++;
        state.bumpStrength = strength;
      });
    },
    update(frameDt, alpha) {
      const sideways = car.wheelsOnGround > 1 ? car.speed * -car.body.angvel().y : 0;
      motion.update(frameDt, sideways, car.wheelsOnGround > 1 ? acceleration : 0);
      signal.update(frameDt, car.steerAngle, car.speed);
      show(alpha);
      if (ctx.debug.enabled) {
        ctx.debug.set('Speed', `${(car.speed * 3.6).toFixed(0)} km/h, gear ${state.gear}, ${state.rpm.toFixed(0)} rpm`);
        ctx.debug.set(
          'Car',
          `${state.position.x.toFixed(1)}, ${state.position.z.toFixed(1)}, ${((state.heading * 180) / Math.PI).toFixed(0)}°, ${state.wheelsOnGround} wheels`,
        );
      }
    },
    setPaused(paused) {
      if (paused) player.release();
    },
    dispose() {
      player.dispose();
      model.dispose();
      car.dispose();
    },
  };
};

function roofTop({ spec: { body } }: Car, out: Vector3): Vector3 {
  return out.set(0, body.roof, -(body.cabin[1] + body.cabin[2]) / 2);
}

/** In front of the windscreen, so the bonnet is in view and the glass is not. */
function bonnetView({ spec: { body } }: Car, out: Vector3): Vector3 {
  return out.set(0, body.shoulder + 0.29, 0.07 - body.cabin[0]);
}

/** What is interpolated between two simulation steps. */
interface Snapshot {
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  steerAngle: number;
  readonly wheelY: number[];
  readonly wheelSpin: number[];
}

function snapshot(): Snapshot {
  return {
    position: new Vector3(),
    quaternion: new Quaternion(),
    steerAngle: 0,
    wheelY: [0, 0, 0, 0],
    wheelSpin: [0, 0, 0, 0],
  };
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
