import type { Color, Object3D } from 'three';
import { DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, Quaternion, SpotLight, Vector3 } from 'three';
import { ContactShadows } from '../world/contactShadow';
import type { Car } from './cars';
import { buildCar } from './model/buildCar';
import type { Reflections } from './model/carMaterial';
import { createCarMaterial, createGlassMaterial } from './model/carMaterial';
import { FINE, NEAR } from './model/detail';
import { lookOf } from './model/looks';
import { Part } from './model/parts';
import { archTrack, wheelGeometry } from './model/wheels';

/** What the model shows in one frame. Wheels are in the order of CarPhysics.wheels. */
export interface CarPose {
  readonly steerAngle: number;
  readonly wheels: readonly { readonly x: number; readonly y: number; readonly z: number; readonly spin: number }[];
  readonly braking: boolean;
  readonly reversing: boolean;
  readonly lights: boolean;
  /** Indicators that shine right now. */
  readonly left: boolean;
  readonly right: boolean;
  /** Cosmetic movement of the body on its springs: radians, nose up and right side up, and metres. */
  readonly pitch: number;
  readonly roll: number;
  readonly heave: number;
  /** On the Ultra level, see `deepened`. */
  readonly deepPaint?: boolean;
}

export interface CarModel {
  readonly root: Object3D;
  /** Holds everything that moves on the springs. */
  readonly body: Object3D;
  /** sRGB hex. */
  setPaint(color: number): void;
  apply(pose: CarPose): void;
  dispose(): void;
}

export interface CarModelOptions {
  readonly paint: number;
  readonly reflections: Reflections;
  /**
   * The player's own car: clear windows, everything inside, and a light that falls on the road, which costs every pixel on
   * the screen. Other racers do without.
   */
  readonly own?: boolean;
}

/** A made-up car built from code. Four draw calls for the player's car, three for others. */
export function createCarModel(car: Car, { paint, reflections, own = true }: CarModelOptions): CarModel {
  const look = lookOf(car);
  const { halfWidth, halfLength, nose } = look.shape;
  const detail = own ? FINE : NEAR;
  const root = new Group();
  const body = new Group();
  root.add(body);

  const { body: shell, glass } = buildCar(look, detail);
  const skin = createCarMaterial({ reflections, lacquer: true });
  const shellMesh = new Mesh(shell, skin.material);
  shellMesh.castShadow = shellMesh.receiveShadow = true;
  body.add(shellMesh);
  const glassMaterial = glass && createGlassMaterial(reflections);
  if (glass && glassMaterial) body.add(new Mesh(glass, glassMaterial));

  // The front wheels stay inside their arches. The rear ones stand out a little, so that they show from behind.
  const frontTrack = Math.min(look.wheel.halfTrack + STANCE, archTrack(look));
  const wheelShape = wheelGeometry(look.wheel, detail);
  const wheels = new InstancedMesh(wheelShape, skin.material, 4);
  wheels.instanceMatrix.setUsage(DynamicDrawUsage);
  wheels.castShadow = own;
  wheels.receiveShadow = true;
  // Always next to the body, so a separate visibility test is not worth its bounding sphere.
  wheels.frustumCulled = false;
  root.add(wheels);

  const contact = new ContactShadows(root, 1);
  contact.place(0, new Vector3(), new Quaternion(), halfWidth - 0.05, halfLength - 0.1);
  contact.count = 1;

  // Stays in the scene at zero by day: adding a light recompiles every shader and drops frames.
  const beam = new SpotLight(0xfff1d0, 0, 90, 0.55, 0.8, 1.2);
  beam.position.set(0, nose + 0.04, -halfLength - 0.05);
  beam.target.position.set(0, 0, -24);
  if (own) root.add(beam, beam.target);

  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const spin = new Quaternion();
  const position = new Vector3();
  let painted = paint, deep = false;
  const setPaint = (color: number): void => {
    painted = color;
    skin.paint.set(color);
    if (deep) deepened(skin.paint);
  };
  setPaint(paint);

  return {
    root,
    body,
    setPaint,
    apply(pose) {
      if (deep !== Boolean(pose.deepPaint)) {
        deep = Boolean(pose.deepPaint);
        setPaint(painted);
      }
      body.rotation.set(pose.pitch, 0, pose.roll);
      body.position.y = pose.heave;
      pose.wheels.forEach((w, i) => {
        // The rim looks away from the car, so the wheels on the left are turned round and roll the other way.
        const isLeft = w.x < 0;
        rotation.setFromAxisAngle(Y, (i < 2 ? -pose.steerAngle : 0) + (isLeft ? Math.PI : 0));
        rotation.multiply(spin.setFromAxisAngle(X, isLeft ? w.spin : -w.spin));
        wheels.setMatrixAt(i, matrix.compose(position.set((isLeft ? -1 : 1) * (i < 2 ? frontTrack : Math.abs(w.x) + STANCE), w.y, w.z), rotation, ONE));
      });
      wheels.instanceMatrix.needsUpdate = true;
      const { lamps } = skin;
      lamps[Part.Head] = pose.lights ? 2.4 : 0;
      lamps[Part.Tail] = pose.braking ? 2.6 : pose.lights ? 0.9 : 0;
      lamps[Part.Brake] = pose.braking ? 4 : 0;
      lamps[Part.Reverse] = pose.reversing ? 1.6 : 0;
      lamps[Part.Left] = pose.left ? 2.6 : 0;
      lamps[Part.Right] = pose.right ? 2.6 : 0;
      beam.intensity = pose.lights ? 450 : 0;
    },
    dispose() {
      root.removeFromParent();
      shell.dispose();
      glass?.dispose();
      glassMaterial?.dispose();
      wheels.dispose();
      wheelShape.dispose();
      skin.material.dispose();
      beam.dispose();
      contact.dispose();
    },
  };
}

/**
 * The tone mapping of the lower levels shows paint darker in its weaker channels: an orange looks red. Ultra shows colours as
 * they are, so there the paint itself is changed, and the car has the colour that the player knows from the garage.
 */
function deepened(paint: Color): void {
  const most = Math.max(paint.r, paint.g, paint.b, 1e-4);
  paint.setRGB(...(paint.toArray().map((v) => most * (v / most) ** 1.3) as [number, number, number]));
}

/** The rear wheels are drawn this much farther out than the physics has them, so that they show from behind. Metres. */
const STANCE = 0.025;
const ONE = new Vector3(1, 1, 1);
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
