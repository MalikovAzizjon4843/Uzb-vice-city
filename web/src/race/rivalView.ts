import type { Scene, Texture } from 'three';
import { CanvasTexture, SRGBColorSpace, Sprite, SpriteMaterial } from 'three';
import { headingToYaw } from '../contracts/geo';
import type { CarModel } from '../vehicle/carModel';
import { createCarModel } from '../vehicle/carModel';
import { findCar } from '../vehicle/cars';
import type { Rival } from './rival';

/** Farther cars are too small to see and cost four draw calls each. */
const CAR_REACH = 450;
const LABEL_REACH = 140;
/** Height of a name per metre of distance, so it is equally big everywhere on the screen. */
const LABEL_SIZE = 0.028;
const LABEL_PIXELS = 48;

/** Another racer's car with the name above it. */
export class RivalView {
  readonly #model: CarModel;
  readonly #label: Sprite;
  readonly #texture: CanvasTexture;
  readonly #scale: number;
  readonly #pose: {
    steerAngle: number;
    readonly wheels: { readonly x: number; readonly y: number; readonly z: number; spin: number }[];
    braking: boolean;
    lights: boolean;
    readonly reversing: boolean;
    readonly left: boolean;
    readonly right: boolean;
    readonly pitch: number;
    readonly roll: number;
    readonly heave: number;
  };
  readonly #wheelRadius: number;

  constructor(scene: Scene, reflections: Texture, carId: string, name: string, color: string) {
    const car = findCar(carId);
    const { spec } = car;
    this.#model = createCarModel(car, { paint: Number.parseInt(color.slice(1), 16), reflections, own: false });
    this.#wheelRadius = spec.wheelRadius;
    const { halfTrack: x, halfWheelbase: z, wheelRadius: y } = spec;
    this.#pose = {
      steerAngle: 0,
      wheels: [[-x, -z], [x, -z], [-x, z], [x, z]].map(([wx, wz]) => ({ x: wx!, y, z: wz!, spin: 0 })),
      braking: false,
      lights: false,
      reversing: false,
      left: false,
      right: false,
      pitch: 0,
      roll: 0,
      heave: 0,
    };
    const canvas = drawLabel(name, color);
    this.#texture = new CanvasTexture(canvas);
    this.#texture.colorSpace = SRGBColorSpace;
    this.#scale = canvas.width / canvas.height;
    this.#label = new Sprite(new SpriteMaterial({ map: this.#texture, depthWrite: false, fog: false }));
    this.#label.position.y = spec.body.roof + 0.75;
    this.#model.root.add(this.#label);
    scene.add(this.#model.root);
  }

  update(rival: Rival, dt: number, camera: { readonly x: number; readonly z: number }, lights: boolean): void {
    const { root } = this.#model;
    const distance = Math.hypot(rival.x - camera.x, rival.z - camera.z);
    root.visible = distance < CAR_REACH;
    if (!root.visible) return;
    root.position.set(rival.x, 0, rival.z);
    root.rotation.y = headingToYaw(rival.heading);
    this.#label.visible = distance < LABEL_REACH;
    const height = LABEL_SIZE * distance;
    this.#label.scale.set(height * this.#scale, height, 1);
    const pose = this.#pose;
    pose.steerAngle = rival.steer;
    pose.braking = rival.braking;
    pose.lights = lights;
    for (const wheel of pose.wheels) wheel.spin += (rival.speed / this.#wheelRadius) * dt;
    this.#model.apply(pose);
  }

  dispose(): void {
    this.#label.material.dispose();
    this.#texture.dispose();
    this.#model.dispose();
  }
}

function drawLabel(name: string, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `600 ${LABEL_PIXELS * 0.6}px system-ui, sans-serif`;
  ctx.font = font;
  const edge = LABEL_PIXELS * 0.35;
  const dot = LABEL_PIXELS * 0.17;
  canvas.width = Math.ceil(ctx.measureText(name).width + edge * 2 + dot * 3);
  canvas.height = LABEL_PIXELS;
  // Setting the size has cleared the font.
  ctx.font = font;
  ctx.fillStyle = 'rgb(11 31 38 / 78%)';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, LABEL_PIXELS * 0.3);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(edge + dot, LABEL_PIXELS / 2, dot, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, edge + dot * 3, LABEL_PIXELS * 0.53);
  return canvas;
}
