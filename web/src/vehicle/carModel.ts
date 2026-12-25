import type { Object3D } from 'three';
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  ShapeGeometry,
  SpotLight,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarSpec } from './carSpec';
import { WHEEL_COUNT } from './carPhysics';

/** What the model shows in one frame. Wheels are in the order of CarPhysics.wheels. */
export interface CarPose {
  readonly steerAngle: number;
  readonly wheels: readonly { readonly x: number; readonly y: number; readonly z: number; readonly spin: number }[];
  readonly braking: boolean;
  /** 0 day, 1 night. */
  readonly darkness: number;
  /** Cosmetic lean of the body on its springs, radians. */
  readonly roll: number;
}

export interface CarModel {
  readonly root: Object3D;
  apply(pose: CarPose): void;
  dispose(): void;
}

const PAINT = 0xc2410c;
const SHOULDER_Y = 0.88;
const ROOF_Y = 1.4;

/** A made-up saloon built from code. Six draw calls. */
export function createCarModel(spec: CarSpec): CarModel {
  const root = new Group();
  const body = new Group();
  root.add(body);
  const parts: { geometry: BufferGeometry; material: MeshStandardMaterial }[] = [];
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial): Mesh => {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    body.add(mesh);
    parts.push({ geometry, material });
    return mesh;
  };

  const w = spec.body.halfWidth;
  const paint = new MeshStandardMaterial({ color: PAINT, roughness: 0.38, metalness: 0.15 });
  const trim = new MeshStandardMaterial({ color: 0x15181d, roughness: 0.8 });
  const glass = new MeshStandardMaterial({ color: 0x1c2a38, roughness: 0.12, metalness: 0.3 });
  const lamp = new MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.3, emissive: 0xfff3d6 });
  const tail = new MeshStandardMaterial({ color: 0x7f1010, roughness: 0.4, emissive: 0xff1a1a });

  add(merge([lowerBody(spec), cabin(w)]), paint);
  add(windows(w), glass).castShadow = false;
  add(
    merge([
      // Floor, bumpers, grille, mirrors.
      box(w * 1.5, 0.16, 3.9, 0, 0.3, 0),
      box(w * 1.7, 0.16, 0.1, 0, 0.36, -2.15),
      box(w * 1.7, 0.16, 0.1, 0, 0.36, 2.15),
      box(0.8, 0.14, 0.05, 0, 0.58, -2.155),
      box(0.2, 0.13, 0.1, -w - 0.06, 0.98, -0.62),
      box(0.2, 0.13, 0.1, w + 0.06, 0.98, -0.62),
    ]),
    trim,
  );
  add(merge([box(0.4, 0.13, 0.08, -0.62, 0.62, -2.13), box(0.4, 0.13, 0.08, 0.62, 0.62, -2.13)]), lamp);
  add(merge([box(0.36, 0.14, 0.08, -0.66, 0.72, 2.13), box(0.36, 0.14, 0.08, 0.66, 0.72, 2.13)]), tail);

  const wheelGeometry = wheel(spec.wheelRadius);
  const wheelMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const wheels = new InstancedMesh(wheelGeometry, wheelMaterial, WHEEL_COUNT);
  wheels.instanceMatrix.setUsage(DynamicDrawUsage);
  wheels.castShadow = true;
  // Always next to the body, so a separate visibility test is not worth its bounding sphere.
  wheels.frustumCulled = false;
  root.add(wheels);

  // Stays in the scene at zero by day: adding a light recompiles every shader and drops frames.
  const beam = new SpotLight(0xfff1d0, 0, 90, 0.55, 0.8, 1.2);
  beam.position.set(0, 0.7, -2.1);
  beam.target.position.set(0, 0, -24);
  root.add(beam, beam.target);

  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const spin = new Quaternion();
  const position = new Vector3();
  const ONE = new Vector3(1, 1, 1);
  const X = new Vector3(1, 0, 0);
  const Y = new Vector3(0, 1, 0);

  return {
    root,
    apply(pose) {
      body.rotation.z = pose.roll;
      pose.wheels.forEach((wheelPose, i) => {
        rotation.setFromAxisAngle(Y, i < 2 ? -pose.steerAngle : 0);
        rotation.multiply(spin.setFromAxisAngle(X, -wheelPose.spin));
        wheels.setMatrixAt(i, matrix.compose(position.set(wheelPose.x, wheelPose.y, wheelPose.z), rotation, ONE));
      });
      wheels.instanceMatrix.needsUpdate = true;
      const lights = pose.darkness > 0.35;
      lamp.emissiveIntensity = lights ? 2 : 0.05;
      tail.emissiveIntensity = pose.braking ? 2.2 : lights ? 0.6 : 0.05;
      beam.intensity = lights ? 450 : 0;
    },
    dispose() {
      root.removeFromParent();
      for (const { geometry, material } of parts) {
        geometry.dispose();
        material.dispose();
      }
      wheels.dispose();
      wheelGeometry.dispose();
      wheelMaterial.dispose();
      beam.dispose();
    },
  };
}

function box(sx: number, sy: number, sz: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(sx, sy, sz).translate(x, y, z);
}

function merge(list: BufferGeometry[]): BufferGeometry {
  const plain = list.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    return flat;
  });
  const merged = mergeGeometries(plain);
  for (const g of new Set([...list, ...plain])) g.dispose();
  return merged;
}

/** Turns a side view, drawn with x forward and y up, into the car's frame. The width runs along X. */
function extrudeSide(shape: Shape, halfWidth: number, bevel: number): BufferGeometry {
  return new ExtrudeGeometry(shape, {
    depth: (halfWidth - bevel) * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 10,
  })
    .translate(0, 0, -(halfWidth - bevel))
    .rotateY(Math.PI / 2);
}

function lowerBody(spec: CarSpec): BufferGeometry {
  const arch = spec.wheelRadius + 0.09;
  const axle = spec.halfWheelbase;
  const s = new Shape();
  s.moveTo(-2.06, 0.34);
  s.lineTo(-axle - arch, 0.3);
  s.absarc(-axle, spec.wheelRadius, arch, Math.PI, 0, true);
  s.lineTo(axle - arch, 0.26);
  s.absarc(axle, spec.wheelRadius, arch, Math.PI, 0, true);
  s.lineTo(2.04, 0.3);
  s.quadraticCurveTo(2.14, 0.5, 2.06, 0.66);
  s.quadraticCurveTo(1.7, 0.8, 0.95, SHOULDER_Y - 0.03);
  s.lineTo(-1.6, SHOULDER_Y);
  s.lineTo(-2.06, 0.86);
  s.quadraticCurveTo(-2.14, 0.6, -2.06, 0.34);
  return extrudeSide(s, spec.body.halfWidth, 0.05);
}

/** Half the width of the cabin at a height: it leans in towards the roof. */
function cabinHalfWidth(w: number, y: number): number {
  const t = Math.max(0, (y - SHOULDER_Y) / (ROOF_Y - SHOULDER_Y));
  return w - 0.06 - t * 0.17;
}

function cabin(w: number): BufferGeometry {
  const s = new Shape();
  s.moveTo(0.98, SHOULDER_Y - 0.1);
  s.lineTo(0.92, SHOULDER_Y);
  s.lineTo(0.2, ROOF_Y - 0.03);
  s.quadraticCurveTo(-0.35, ROOF_Y + 0.04, -0.95, ROOF_Y - 0.03);
  s.lineTo(-1.62, SHOULDER_Y);
  s.lineTo(-1.66, SHOULDER_Y - 0.1);
  const g = extrudeSide(s, 1, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, Math.sign(p.getX(i)) * cabinHalfWidth(w, p.getY(i)));
  g.computeVertexNormals();
  return g;
}

function windows(w: number): BufferGeometry {
  const gap = 0.012;
  const side = (outline: [number, number][], sign: number): BufferGeometry => {
    const s = new Shape();
    outline.forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
    const g = new ShapeGeometry(s).toNonIndexed();
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const forward = p.getX(i);
      const y = p.getY(i);
      p.setXYZ(i, sign * (cabinHalfWidth(w, y) + gap), y, -forward);
    }
    if (sign < 0) flip(g);
    g.computeVertexNormals();
    return g;
  };
  const front: [number, number][] = [
    [-0.38, 0.93],
    [0.74, 0.93],
    [0.19, 1.32],
    [-0.38, 1.33],
  ];
  const rear: [number, number][] = [
    [-1.42, 0.93],
    [-0.46, 0.93],
    [-0.46, 1.33],
    [-0.92, 1.32],
  ];
  // Between two points of the cabin outline, across the whole width.
  const across = (x0: number, y0: number, x1: number, y1: number): BufferGeometry => {
    const a = cabinHalfWidth(w, y0) - 0.07;
    const b = cabinHalfWidth(w, y1) - 0.05;
    const facing = Math.sign(x0 - x1);
    const lift = facing * gap;
    const g = new BufferGeometry();
    const v = [
      [-a, y0 + gap, -x0 - lift],
      [a, y0 + gap, -x0 - lift],
      [b, y1 + gap, -x1 - lift],
      [-b, y1 + gap, -x1 - lift],
    ] as const;
    g.setAttribute('position', new Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((i) => v[i]!), 3));
    if (facing > 0) flip(g);
    g.computeVertexNormals();
    return g;
  };
  return merge([
    side(front, 1),
    side(rear, 1),
    side(front, -1),
    side(rear, -1),
    across(0.86, 0.93, 0.27, 1.32),
    across(-1.56, 0.93, -1.02, 1.32),
  ]);
}

/** Turns every triangle to face the other way. */
function flip(g: BufferGeometry): void {
  const p = g.getAttribute('position');
  const a = new Vector3();
  const b = new Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i + 1);
    b.fromBufferAttribute(p, i + 2);
    p.setXYZ(i + 1, b.x, b.y, b.z);
    p.setXYZ(i + 2, a.x, a.y, a.z);
  }
}

function wheel(radius: number): BufferGeometry {
  const width = 0.21;
  const coloured = (g: BufferGeometry, hex: number): BufferGeometry => {
    const flat = g.index ? g.toNonIndexed() : g;
    const { r, g: green, b } = new Color(hex);
    const count = flat.getAttribute('position').count;
    flat.setAttribute(
      'color',
      new Float32BufferAttribute(Array.from({ length: count }, () => [r, green, b]).flat(), 3),
    );
    return flat;
  };
  const cylinder = (r: number, length: number, sides: number): BufferGeometry =>
    new CylinderGeometry(r, r, length, sides).rotateZ(Math.PI / 2);
  const spokes = [0, 1, 2, 3, 4].map((i) =>
    coloured(
      new BoxGeometry(width + 0.02, radius * 0.62, 0.05)
        .translate(0, radius * 0.32, 0)
        .rotateX((i * 2 * Math.PI) / 5),
      0xcbd5e1,
    ),
  );
  return merge([
    coloured(cylinder(radius, width, 24), 0x111317),
    coloured(cylinder(radius * 0.68, width + 0.008, 20), 0x3b424c),
    coloured(cylinder(radius * 0.16, width + 0.03, 10), 0xcbd5e1),
    ...spokes,
  ]);
}
