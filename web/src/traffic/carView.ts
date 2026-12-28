import type { BufferGeometry, Frustum, MeshStandardMaterial, Scene } from 'three';
import {
  AdditiveBlending, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion,
  ShaderMaterial, Sphere, UniformsLib, UniformsUtils, Vector3,
} from 'three';
import type { Reflections } from '../vehicle/model/carMaterial';
import { createCarMaterial } from '../vehicle/model/carMaterial';
import { FAR, NEAR } from '../vehicle/model/detail';
import { ContactShadows } from '../world/contactShadow';
import { CAR_LOOKS } from './carLooks';
import { trafficCar } from './carShape';
import { CAR_TYPES } from './carTypes';
import type { Car } from './cars';

/** Cars closer to the camera than this have arches, window frames and round wheels. Metres, at full quality. */
const NEAR_RANGE = 42;
/** No car reaches farther from its middle. */
const CAR_RADIUS = 2.8;

export interface CarFrame {
  readonly alpha: number;
  readonly time: number;
  /** Headlights are on. */
  readonly lit: boolean;
  /** What the camera sees, and where it is. */
  readonly frustum: Frustum;
  readonly eye: Vector3;
  /** Share of the full distance for fine models. */
  readonly detail: number;
}

/** Copies of one model with the attribute `state`: brake, left and right indicator, turn of the wheels. `plate` is the number. */
class Fleet {
  readonly mesh: InstancedMesh;
  readonly #state: InstancedBufferAttribute;
  readonly #plate: InstancedBufferAttribute;

  constructor(geometry: BufferGeometry, material: MeshStandardMaterial, capacity: number) {
    this.#state = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    geometry.setAttribute('state', this.#state);
    this.#plate = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage);
    geometry.setAttribute('plate', this.#plate);
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, new Color());
    this.mesh.receiveShadow = true;
    // Only cars that the camera sees are counted, and the shadow needs the others too.
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  set(i: number, p: Placed): void {
    this.mesh.setMatrixAt(i, p.matrix);
    this.mesh.setColorAt(i, p.color);
    this.#state.setXYZW(i, p.brake, p.left, p.right, p.roll);
    this.#plate.setX(i, p.plate);
  }

  upload(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.#state.needsUpdate = true;
    this.#plate.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/** One car in this frame. */
interface Placed {
  readonly matrix: Matrix4;
  readonly color: Color;
  type: number;
  seen: boolean;
  near: boolean;
  brake: number;
  left: number;
  right: number;
  roll: number;
  plate: number;
}

/**
 * Draws all cars, two models for each type. The simple one also throws the shadow of the fine one, so a near car is not
 * drawn finely three times.
 */
export class CarView {
  readonly #near: readonly Fleet[];
  readonly #far: readonly Fleet[];
  /** Cars of a type with a shadow, whether they are seen or not. */
  readonly #shadows: number[] = CAR_TYPES.map(() => 0);
  readonly #material: MeshStandardMaterial;
  readonly #night: { value: number };
  readonly #beams: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  readonly #contacts: ContactShadows;
  readonly #placed: Placed[];
  readonly #position = new Vector3();
  readonly #turn = new Quaternion();
  readonly #next = new Quaternion();
  readonly #sphere = new Sphere(new Vector3(), CAR_RADIUS);

  constructor(scene: Scene, capacity: number, reflections: Reflections) {
    const { material, night } = createCarMaterial({ reflections, fleet: true });
    this.#material = material;
    this.#night = night;
    this.#near = CAR_LOOKS.map((look) => new Fleet(trafficCar(look, NEAR), material, capacity));
    this.#far = CAR_LOOKS.map((look) => new Fleet(trafficCar(look, FAR), material, capacity));
    this.#far.forEach(({ mesh }, type) => {
      let seen = 0;
      mesh.castShadow = true;
      mesh.onBeforeShadow = () => {
        seen = mesh.count;
        mesh.count = this.#shadows[type]!;
      };
      mesh.onAfterShadow = () => void (mesh.count = seen);
    });
    for (const { mesh } of [...this.#near, ...this.#far]) scene.add(mesh);
    this.#placed = Array.from({ length: capacity }, () => ({
      matrix: new Matrix4(), color: new Color(), type: 0, seen: false, near: false, brake: 0, left: 0, right: 0, roll: 0, plate: 0,
    }));
    this.#contacts = new ContactShadows(scene, capacity);
    this.#beams = createBeams(capacity);
    scene.add(this.#beams);
  }

  update(cars: readonly Car[], { alpha, time, lit, frustum, eye, detail }: CarFrame): void {
    this.#night.value = lit ? 1 : 0;
    const blink = time % 0.8 < 0.45 ? 1 : 0;
    let beams = 0;
    cars.forEach((car, n) => {
      const { before: a, now: b } = car;
      const mix = (from: number, to: number): number => from + (to - from) * alpha;
      this.#position.set(mix(a.x, b.x), mix(a.y, b.y), mix(a.z, b.z));
      this.#turn.set(a.qx, a.qy, a.qz, a.qw).slerp(this.#next.set(b.qx, b.qy, b.qz, b.qw), alpha);
      const { halfWidth, halfLength } = CAR_TYPES[car.type]!;
      this.#contacts.place(n, this.#position, this.#turn, halfWidth - 0.05, halfLength - 0.1);
      const p = this.#placed[n]!;
      p.matrix.compose(this.#position, this.#turn, ONE);
      p.color.set(car.color);
      p.type = car.type;
      p.plate = car.plate;
      p.near = this.#position.distanceTo(eye) < NEAR_RANGE * detail;
      this.#sphere.center.copy(this.#position).y += 0.8;
      p.seen = frustum.intersectsSphere(this.#sphere);
      // Both indicators blink on a car that was hit.
      const hazard = car.mode === 'loose' && car.speed < 1;
      const side = (s: number): number => (hazard || car.signal === s ? blink : 0);
      p.brake = car.braking ? 1 : 0;
      p.left = side(-1);
      p.right = side(1);
      p.roll = (car.odometer / CAR_LOOKS[car.type]!.wheel.radius) % (Math.PI * 2);
      if (lit && car.mode === 'driving') this.#beams.setMatrixAt(beams++, p.matrix);
    });
    CAR_TYPES.forEach((_, type) => this.#fill(type, cars.length));
    this.#contacts.count = cars.length;
    this.#beams.count = beams;
    this.#beams.visible = beams > 0;
    this.#beams.instanceMatrix.needsUpdate = true;
  }

  /** The simple model gets the cars that are seen as such first, and after them those that only throw a shadow. */
  #fill(type: number, count: number): void {
    const near = this.#near[type]!, far = this.#far[type]!;
    let fine = 0, simple = 0;
    for (let i = 0; i < count; i++) {
      const p = this.#placed[i]!;
      if (p.type !== type || !p.seen) continue;
      if (p.near) near.set(fine++, p);
      else far.set(simple++, p);
    }
    let shadows = simple;
    for (let i = 0; i < count; i++) {
      const p = this.#placed[i]!;
      if (p.type === type && (p.near || !p.seen)) far.set(shadows++, p);
    }
    near.mesh.count = fine;
    near.mesh.visible = fine > 0;
    far.mesh.count = simple;
    far.mesh.visible = shadows > 0;
    this.#shadows[type] = shadows;
    near.upload();
    far.upload();
  }

  dispose(): void {
    for (const fleet of [...this.#near, ...this.#far]) fleet.dispose();
    this.#beams.removeFromParent();
    this.#beams.geometry.dispose();
    this.#beams.dispose();
    this.#beams.material.dispose();
    this.#contacts.dispose();
    this.#material.dispose();
  }
}

const ONE = new Vector3(1, 1, 1);

/** Light of the headlamps on the road. Real lights for dozens of cars would cost far too much. */
function createBeams(capacity: number): InstancedMesh<PlaneGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    uniforms: UniformsUtils.merge([UniformsLib.fog]),
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      #include <fog_pars_fragment>
      void main() {
        float ahead = vUv.y;
        float side = abs(vUv.x - 0.5) * 2.0 / mix(0.35, 1.0, ahead);
        float light = smoothstep(1.0, 0.2, side) * smoothstep(0.0, 0.12, ahead) * pow(1.0 - ahead, 1.4);
        float haze = 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.68) * light * 0.3 * haze, 1.0);
      }`,
    transparent: true, depthWrite: false, depthTest: true, blending: AdditiveBlending, fog: true,
  });
  const geometry = new PlaneGeometry(6.5, 16).rotateX(-Math.PI / 2).translate(0, 0.03, -10);
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}
