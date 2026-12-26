import type { BufferGeometry, Scene } from 'three';
import {
  AdditiveBlending, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, PlaneGeometry,
  Quaternion, ShaderMaterial, UniformsLib, UniformsUtils, Vector3,
} from 'three';
import { ContactShadows } from '../world/contactShadow';
import { CAR_TYPES } from './carTypes';
import type { Car } from './cars';
import { box, cylinder, merge, part, taper } from './shapes';

/** Parts that the shader treats differently. */
const Part = { Plain: 0, Paint: 1, Head: 2, Tail: 3, Left: 4, Right: 5 } as const;

const GLASS = 0x18222c;
const TRIM = 0x15171a;
const RUBBER = 0x111214;
const RIM = 0x8b9096;
const LAMP = 0xdfe3e6;
const RED = 0x7d0606;
const AMBER = 0xb8650f;
/** The body is drawn a little inside its lane markings but wheels must touch the road. */
const WHEEL = 0.31;

/** Heights of sills, waist, window tops and roof, and how far the cabin reaches. Fractions of half the length. */
interface Style {
  readonly waist: number;
  readonly hood: number;
  readonly cabinFront: number;
  readonly cabinBack: number;
  readonly roofFront: number;
  readonly roofBack: number;
  readonly clearance: number;
}

const STYLES: readonly Style[] = [
  { waist: 0.86, hood: 0.78, cabinFront: -0.42, cabinBack: 0.74, roofFront: -0.08, roofBack: 0.42, clearance: 0.24 },
  { waist: 0.88, hood: 0.82, cabinFront: -0.5, cabinBack: 0.98, roofFront: -0.14, roofBack: 0.8, clearance: 0.22 },
  { waist: 0.98, hood: 0.98, cabinFront: -0.97, cabinBack: 0.98, roofFront: -0.68, roofBack: 0.93, clearance: 0.24 },
  { waist: 1.02, hood: 0.98, cabinFront: -0.44, cabinBack: 0.98, roofFront: -0.18, roofBack: 0.86, clearance: 0.34 },
];

function carGeometry(index: number): BufferGeometry {
  const { halfLength: l, halfWidth: w, height } = CAR_TYPES[index]!;
  const s = STYLES[index]!;
  const roof = height - 0.07;
  const cabinLow = { y: s.waist, w: w - 0.07, front: l * s.cabinFront, back: l * s.cabinBack };
  const cabinHigh = { y: roof, w: w - 0.2, front: l * s.roofFront, back: l * s.roofBack };
  const at = (y: number, grow = 0): { y: number; w: number; front: number; back: number } => {
    const t = (y - s.waist) / (roof - s.waist);
    const mix = (a: number, b: number): number => a + (b - a) * t;
    return {
      y, w: mix(cabinLow.w, cabinHigh.w) + grow,
      front: mix(cabinLow.front, cabinHigh.front) - grow, back: mix(cabinLow.back, cabinHigh.back) + grow,
    };
  };
  const middle = (s.clearance + s.hood) / 2;
  const parts = [
    // Two tapers make the sides bulge a little, which catches the light.
    part(taper({ y: s.clearance, w: w - 0.05, front: -l + 0.1, back: l - 0.1 }, { y: middle, w, front: -l, back: l }), 0xffffff, Part.Paint),
    part(taper({ y: middle, w, front: -l, back: l }, { y: s.hood, w: w - 0.03, front: -l + 0.07, back: l - 0.04 }), 0xffffff, Part.Paint),
    part(taper({ y: s.hood, w: w - 0.03, front: l * s.cabinFront - 0.12, back: l - 0.04 }, cabinLow), 0xffffff, Part.Paint),
    part(taper(cabinLow, cabinHigh), GLASS),
    part(taper(at(roof - 0.01, 0.015), { ...cabinHigh, y: height, w: cabinHigh.w - 0.05, front: cabinHigh.front + 0.08, back: cabinHigh.back - 0.06 }), 0xffffff, Part.Paint),
    part(box(w * 1.7, 0.14, 0.06, 0, s.clearance + 0.1, -l + 0.01), TRIM),
    part(box(w * 1.7, 0.14, 0.06, 0, s.clearance + 0.1, l - 0.01), TRIM),
    part(box(w * 0.9, 0.12, 0.04, 0, middle + 0.06, -l), TRIM),
    part(box(0.46, 0.11, 0.02, 0, middle, l + 0.005), 0xe8e8e4),
  ];
  // Door pillars in body colour.
  const pillar = (z: number): BufferGeometry[] =>
    [-1, 1].map((side) => {
      const g = taper({ y: s.waist, w: 0.02, front: z - 0.05, back: z + 0.05 }, { y: roof, w: 0.02, front: z - 0.04, back: z + 0.04 });
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + side * (at(p.getY(i)).w - 0.005));
      g.computeVertexNormals();
      return part(g, 0xffffff, Part.Paint);
    });
  parts.push(...pillar(l * (s.roofFront + s.roofBack) * 0.5), ...pillar(l * s.roofBack * 0.98));
  for (const side of [-1, 1]) {
    const blink = side < 0 ? Part.Left : Part.Right;
    parts.push(
      part(box(0.34, 0.14, 0.05, side * (w - 0.24), middle + 0.08, -l + 0.02), LAMP, Part.Head),
      part(box(0.12, 0.14, 0.07, side * (w - 0.05), middle + 0.08, -l + 0.06), AMBER, blink),
      part(box(0.3, 0.16, 0.05, side * (w - 0.22), middle + 0.1, l - 0.01), RED, Part.Tail),
      part(box(0.12, 0.16, 0.07, side * (w - 0.05), middle + 0.1, l - 0.04), AMBER, blink),
      part(box(0.16, 0.11, 0.08, side * (w + 0.05), s.waist + 0.08, at(s.waist + 0.08).front + 0.12), TRIM),
    );
    for (const z of [-l * 0.6, l * 0.6]) {
      parts.push(
        part(cylinder(WHEEL, WHEEL, 0.2, 14).rotateZ(Math.PI / 2).translate(side * (w - 0.1), WHEEL, z), RUBBER),
        part(cylinder(WHEEL * 0.6, WHEEL * 0.6, 0.02, 8).rotateZ(Math.PI / 2).translate(side * (w + 0.005), WHEEL, z), RIM),
      );
    }
  }
  return merge(parts);
}

/** Copies of one model. `state` is brake, left and right indicator for each. */
export class CarView {
  readonly #meshes: readonly InstancedMesh[];
  readonly #states: readonly InstancedBufferAttribute[];
  readonly #material: MeshLambertMaterial;
  readonly #beams: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  readonly #contacts: ContactShadows;
  readonly #night = { value: 0 };
  readonly #scene: Scene;
  readonly #matrix = new Matrix4();
  readonly #position = new Vector3();
  readonly #turn = new Quaternion();
  readonly #next = new Quaternion();
  readonly #color = new Color();

  constructor(scene: Scene, capacity: number) {
    this.#scene = scene;
    this.#material = carMaterial(this.#night);
    this.#states = CAR_TYPES.map(() => new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage));
    this.#meshes = CAR_TYPES.map((_, i) => {
      const geometry = carGeometry(i);
      geometry.setAttribute('state', this.#states[i]!);
      const mesh = new InstancedMesh(geometry, this.#material, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, this.#color);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
    this.#contacts = new ContactShadows(scene, capacity);
    this.#beams = createBeams(capacity);
    scene.add(this.#beams);
  }

  update(cars: readonly Car[], alpha: number, time: number, lit: boolean): void {
    const counts = CAR_TYPES.map(() => 0);
    this.#night.value = lit ? 1 : 0;
    const blink = time % 0.8 < 0.45 ? 1 : 0;
    let beams = 0;
    let placed = 0;
    for (const car of cars) {
      const { before: a, now: b } = car;
      const mix = (from: number, to: number): number => from + (to - from) * alpha;
      this.#position.set(mix(a.x, b.x), mix(a.y, b.y), mix(a.z, b.z));
      this.#turn.set(a.qx, a.qy, a.qz, a.qw).slerp(this.#next.set(b.qx, b.qy, b.qz, b.qw), alpha);
      this.#matrix.compose(this.#position, this.#turn, ONE);
      const { halfWidth, halfLength } = CAR_TYPES[car.type]!;
      this.#contacts.place(placed++, this.#position, this.#turn, halfWidth - 0.05, halfLength - 0.1);
      const mesh = this.#meshes[car.type]!;
      const i = counts[car.type]!++;
      mesh.setMatrixAt(i, this.#matrix);
      mesh.setColorAt(i, this.#color.set(car.color));
      // Both indicators blink on a car that was hit.
      const hazard = car.mode === 'loose' && car.speed < 1;
      const side = (s: number): number => (hazard || car.signal === s ? blink : 0);
      this.#states[car.type]!.setXYZ(i, car.braking ? 1 : 0, side(-1), side(1));
      if (lit && car.mode === 'driving') this.#beams.setMatrixAt(beams++, this.#matrix);
    }
    this.#meshes.forEach((mesh, i) => {
      mesh.count = counts[i]!;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      this.#states[i]!.needsUpdate = true;
    });
    this.#contacts.count = placed;
    this.#beams.count = beams;
    this.#beams.visible = beams > 0;
    this.#beams.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [...this.#meshes, this.#beams]) {
      this.#scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#contacts.dispose();
    this.#material.dispose();
    this.#beams.material.dispose();
  }
}

const ONE = new Vector3(1, 1, 1);

function carMaterial(night: { value: number }): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uNight'] = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float part;\nattribute vec3 state;\nvarying float vGlow;\nuniform float uNight;')
      // The instance colour is the paint. Glass, lamps and tyres keep their own.
      .replace(
        '#include <color_vertex>',
        `vColor.rgb = part > 0.5 && part < 1.5 ? instanceColor.rgb : color.rgb;
        vGlow = part < 1.5 ? 0.0 : part < 2.5 ? uNight * 2.5 : part < 3.5 ? max(uNight * 1.2, state.x * 4.0) : part < 4.5 ? state.y * 3.0 : state.z * 3.0;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow;');
  };
  material.customProgramCacheKey = () => 'traffic-car';
  return material;
}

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
