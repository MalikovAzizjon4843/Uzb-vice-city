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
import { ContactShadows } from '../world/contactShadow';
import type { BodyShape, CarSpec } from './carSpec';
import { WHEEL_COUNT } from './carPhysics';

/** What the model shows in one frame. Wheels are in the order of CarPhysics.wheels. */
export interface CarPose {
  readonly steerAngle: number;
  readonly wheels: readonly { readonly x: number; readonly y: number; readonly z: number; readonly spin: number }[];
  readonly braking: boolean;
  readonly lights: boolean;
  /** Cosmetic lean of the body on its springs, radians. */
  readonly roll: number;
}

export interface CarModel {
  readonly root: Object3D;
  apply(pose: CarPose): void;
  dispose(): void;
}

/**
 * A made-up car built from code. Seven draw calls. `headlight` is the light that
 * falls on the road. Only the player's car has one, because each costs every pixel on the screen; without it only the
 * largest part casts a shadow as well.
 */
export function createCarModel(spec: CarSpec, { headlight = true } = {}): CarModel {
  const root = new Group();
  const body = new Group();
  root.add(body);
  const parts: { geometry: BufferGeometry; material: MeshStandardMaterial }[] = [];
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial): Mesh => {
    const mesh = new Mesh(geometry, material);
    // The painted body is the first part.
    mesh.castShadow = headlight || parts.length === 0;
    mesh.receiveShadow = true;
    body.add(mesh);
    parts.push({ geometry, material });
    return mesh;
  };

  const shape = spec.body;
  const { halfWidth: w, halfLength: l, floor, nose, shoulder, roof, cabin: outline } = shape;
  const paint = new MeshStandardMaterial({ color: shape.paint, roughness: 0.38, metalness: 0.15 });
  const trim = new MeshStandardMaterial({ color: 0x15181d, roughness: 0.8 });
  const glass = new MeshStandardMaterial({ color: 0x1c2a38, roughness: 0.12, metalness: 0.3 });
  const lamp = new MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.3, emissive: 0xfff3d6 });
  const tail = new MeshStandardMaterial({ color: 0x7f1010, roughness: 0.4, emissive: 0xff1a1a });

  const paintedParts = [lowerBody(spec), cabin(shape)];
  if (shape.extra === 'spoiler') paintedParts.push(box(w * 1.7, 0.05, 0.28, 0, shoulder + 0.2, l - 0.2));
  add(merge(paintedParts), paint);
  add(windows(shape), glass).castShadow = false;

  const trimParts = [
    // Floor, bumpers, grille, mirrors.
    box(w * 1.5, 0.16, l * 2 - 0.4, 0, floor + 0.05, 0),
    box(w * 1.7, 0.16, 0.1, 0, floor + 0.11, -l),
    box(w * 1.7, 0.16, 0.1, 0, floor + 0.11, l),
    box(w * 0.9, 0.14, 0.05, 0, nose - 0.08, -l - 0.005),
    box(0.2, 0.13, 0.1, -w - 0.06, shoulder + 0.1, 0.3 - outline[0]),
    box(0.2, 0.13, 0.1, w + 0.06, shoulder + 0.1, 0.3 - outline[0]),
  ];
  for (const side of [-1, 1]) {
    if (shape.extra === 'rails') {
      const length = outline[1] - outline[2];
      trimParts.push(box(0.05, 0.06, length, side * (w - 0.3), roof + 0.04, -(outline[1] + outline[2]) / 2));
    }
    if (shape.extra === 'spoiler') trimParts.push(box(0.06, 0.2, 0.12, side * w * 0.6, shoulder + 0.09, l - 0.2));
  }
  add(merge(trimParts), trim);
  const pair = (width: number, y: number, z: number): BufferGeometry =>
    merge([-1, 1].map((side) => box(width, 0.13, 0.08, side * (w - width / 2 - 0.07), y, z)));
  add(pair(w * 0.44, nose - 0.04, -l + 0.02), lamp);
  add(pair(w * 0.4, shoulder - 0.16, l - 0.02), tail);

  const wheelGeometry = wheel(spec.wheelRadius);
  const wheelMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const wheels = new InstancedMesh(wheelGeometry, wheelMaterial, WHEEL_COUNT);
  wheels.instanceMatrix.setUsage(DynamicDrawUsage);
  wheels.castShadow = headlight;
  // Always next to the body, so a separate visibility test is not worth its bounding sphere.
  wheels.frustumCulled = false;
  root.add(wheels);

  const contact = new ContactShadows(root, 1);
  contact.place(0, new Vector3(), new Quaternion(), w - 0.05, l - 0.1);
  contact.count = 1;

  // Stays in the scene at zero by day: adding a light recompiles every shader and drops frames.
  const beam = new SpotLight(0xfff1d0, 0, 90, 0.55, 0.8, 1.2);
  beam.position.set(0, nose + 0.04, -l + 0.05);
  beam.target.position.set(0, 0, -24);
  if (headlight) root.add(beam, beam.target);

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
      const { lights } = pose;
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
      contact.dispose();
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
  const { halfLength, halfWidth, floor, nose, shoulder, cabin: outline } = spec.body;
  const radius = spec.wheelRadius;
  const arch = radius + 0.09;
  const axle = spec.halfWheelbase;
  const end = halfLength - 0.09;
  const s = new Shape();
  s.moveTo(-end, floor + 0.09);
  s.lineTo(-axle - arch, floor + 0.05);
  s.lineTo(-axle - arch, radius);
  s.absarc(-axle, radius, arch, Math.PI, 0, true);
  s.lineTo(-axle + arch, floor + 0.01);
  s.lineTo(axle - arch, floor + 0.01);
  s.lineTo(axle - arch, radius);
  s.absarc(axle, radius, arch, Math.PI, 0, true);
  s.lineTo(axle + arch, floor + 0.05);
  s.lineTo(end - 0.02, floor + 0.05);
  s.quadraticCurveTo(end + 0.08, (floor + nose) / 2, end, nose);
  s.quadraticCurveTo((end + outline[0]) / 2 + 0.2, shoulder - 0.08, outline[0] + 0.03, shoulder - 0.03);
  s.lineTo(outline[3] + 0.02, shoulder);
  s.lineTo(-end, shoulder - 0.02);
  s.quadraticCurveTo(-end - 0.08, (floor + shoulder) / 2, -end, floor + 0.09);
  return extrudeSide(s, halfWidth, 0.05);
}

/** Half the width of the cabin at a height: it leans in towards the roof. */
function cabinHalfWidth({ halfWidth, shoulder, roof }: BodyShape, y: number): number {
  return halfWidth - 0.06 - Math.max(0, (y - shoulder) / (roof - shoulder)) * 0.17;
}

function cabin(shape: BodyShape): BufferGeometry {
  const { shoulder, roof, cabin: [frontFoot, frontTop, rearTop, rearFoot] } = shape;
  const s = new Shape();
  s.moveTo(frontFoot + 0.06, shoulder - 0.1);
  s.lineTo(frontFoot, shoulder);
  s.lineTo(frontTop, roof - 0.03);
  s.quadraticCurveTo((frontTop + rearTop) / 2, roof + 0.04, rearTop, roof - 0.03);
  s.lineTo(rearFoot, shoulder);
  s.lineTo(rearFoot - 0.04, shoulder - 0.1);
  const g = extrudeSide(s, 1, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, Math.sign(p.getX(i)) * cabinHalfWidth(shape, p.getY(i)));
  g.computeVertexNormals();
  return g;
}

function windows(shape: BodyShape): BufferGeometry {
  const { shoulder, roof, cabin: [frontFoot, frontTop, rearTop, rearFoot] } = shape;
  const gap = 0.012;
  const low = shoulder + 0.05;
  const high = roof - 0.08;
  /** Where the windscreen and the rear window are at a height. */
  const along = (foot: number, top: number, y: number): number =>
    foot + ((top - foot) * (y - shoulder)) / (roof - 0.03 - shoulder);
  const frontAt = (y: number): number => along(frontFoot, frontTop, y);
  const rearAt = (y: number): number => along(rearFoot, rearTop, y);

  const side = (outline: [number, number][], sign: number): BufferGeometry => {
    const s = new Shape();
    outline.forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
    const g = new ShapeGeometry(s).toNonIndexed();
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const forward = p.getX(i);
      const y = p.getY(i);
      p.setXYZ(i, sign * (cabinHalfWidth(shape, y) + gap), y, -forward);
    }
    if (sign < 0) flip(g);
    g.computeVertexNormals();
    return g;
  };
  const pillar = (frontTop + rearTop) / 2 - 0.04;
  const front: [number, number][] = [
    [pillar + 0.04, low],
    [frontAt(low) - 0.11, low],
    [frontAt(high) - 0.09, high],
    [pillar + 0.04, high],
  ];
  const rear: [number, number][] = [
    [rearAt(low) + 0.12, low],
    [pillar - 0.04, low],
    [pillar - 0.04, high],
    [rearAt(high) + 0.09, high],
  ];
  // Between two points of the cabin outline, across the whole width.
  const across = (x0: number, x1: number): BufferGeometry => {
    const a = cabinHalfWidth(shape, low) - 0.07;
    const b = cabinHalfWidth(shape, high) - 0.05;
    const facing = Math.sign(x0 - x1);
    const lift = facing * gap;
    const g = new BufferGeometry();
    const v = [
      [-a, low + gap, -x0 - lift],
      [a, low + gap, -x0 - lift],
      [b, high + gap, -x1 - lift],
      [-b, high + gap, -x1 - lift],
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
    across(frontAt(low), frontAt(high)),
    across(rearAt(low), rearAt(high)),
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
