import type { ShaderMaterial as Material } from 'three';
import {
  BufferAttribute, Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2, Vector3,
} from 'three';
import type { GameContext, GameSystem } from '../contracts/game';

/** Drops live in a box around the camera and come back on the other side when they leave it. */
const BOX = new Vector3(36, 18, 36);
const DROPS = 7000;
const SPLASH_BOX = 34;
const SPLASHES = 1600;
/** m/s */
const FALL_SPEED = 9;
const WIND = { rain: 1.2, storm: 4 };
/** A faster camera is a jump to another place, not a drive. */
const MAX_CAMERA_SPEED = 90;

const PIXELS = /* glsl */ `
uniform vec2 uViewport;
uniform vec3 uColor;
varying float vAlpha;
varying vec2 vPart;
`;

const DROP_VERTEX = /* glsl */ `
${PIXELS}
attribute vec3 seed;
uniform vec3 uBox;
uniform vec3 uOffset;
uniform vec3 uStreak;
void main() {
  vec3 p = mod(seed * uBox + uOffset, uBox) - 0.5 * uBox;
  float far = length(p.xz) / (0.5 * uBox.x);
  vec4 a = projectionMatrix * viewMatrix * vec4(cameraPosition + p, 1.0);
  vec4 b = projectionMatrix * viewMatrix * vec4(cameraPosition + p - uStreak, 1.0);
  vPart = position.xy;
  vAlpha = 1.0 - smoothstep(0.6, 1.0, far);
  if (min(a.w, b.w) < 0.6) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  vec2 along = (b.xy / b.w - a.xy / a.w) * uViewport;
  vec2 side = normalize(vec2(-along.y, along.x) + 1e-5);
  // Near drops are 7 mm wide. Far ones keep one pixel and get fainter instead, or they would flicker.
  float width = 0.007 * projectionMatrix[1][1] * uViewport.y / a.w;
  vAlpha *= clamp(width, 0.5, 1.0);
  gl_Position = mix(a, b, position.y);
  gl_Position.xy += side * position.x * clamp(width, 1.0, 4.0) / uViewport * gl_Position.w;
}`;
const DROP_FRAGMENT = /* glsl */ `
${PIXELS}
void main() {
  gl_FragColor = vec4(uColor, vAlpha * 0.6 * (1.0 - vPart.y * 0.7));
  #include <colorspace_fragment>
}`;

const SPLASH_VERTEX = /* glsl */ `
${PIXELS}
attribute vec3 seed;
uniform float uBox;
uniform vec3 uOffset;
uniform float uCycle;
void main() {
  float t = uCycle + seed.y;
  float turn = floor(t);
  float age = t - turn;
  // Every splash is in a new place.
  vec2 place = fract(seed.xz + turn * vec2(0.7549, 0.5698));
  vec2 p = mod(place * uBox + uOffset.xz, uBox) - 0.5 * uBox;
  vec4 mv = viewMatrix * vec4(cameraPosition.x + p.x, 0.015, cameraPosition.z + p.y, 1.0);
  mv.x += position.x * (0.015 + 0.05 * age);
  mv.y += position.y * 0.06 * sin(3.1416 * min(age * 1.15, 1.0));
  vPart = position.xy;
  vAlpha = (1.0 - age) * (1.0 - smoothstep(0.55, 1.0, length(p) / (0.5 * uBox)));
  gl_Position = projectionMatrix * mv;
}`;
const SPLASH_FRAGMENT = /* glsl */ `
${PIXELS}
void main() {
  // A soft crown, open at the top.
  float edge = 0.35 + 0.5 * vPart.y;
  float crown = (1.0 - smoothstep(edge, edge + 0.15, abs(vPart.x))) * mix(1.0, smoothstep(0.0, edge, abs(vPart.x)), vPart.y);
  gl_FragColor = vec4(uColor, vAlpha * crown * (1.0 - vPart.y) * 0.9);
  #include <colorspace_fragment>
}`;

/** Falling rain and splashes on the ground: two draw calls, none in dry weather. */
export function createPrecipitation({ scene, camera, renderer, weather }: GameContext): GameSystem {
  const color = new Color();
  const viewport = new Vector2(1, 1);
  const dropOffset = new Vector3();
  const splashOffset = new Vector3();
  const streak = new Vector3();
  const shared = { uViewport: { value: viewport }, uColor: { value: color } };
  const cycle = { value: 0 };
  const drops = particles(DROPS, DROP_VERTEX, DROP_FRAGMENT, {
    ...shared, uBox: { value: BOX }, uOffset: { value: dropOffset }, uStreak: { value: streak },
  });
  const splashes = particles(SPLASHES, SPLASH_VERTEX, SPLASH_FRAGMENT, {
    ...shared, uBox: { value: SPLASH_BOX }, uOffset: { value: splashOffset }, uCycle: cycle,
  });
  scene.add(drops, splashes);

  const last = new Vector3().copy(camera.position);
  const cameraVelocity = new Vector3();
  const velocity = new Vector3();
  const drift = new Vector3();

  return {
    // Runs after the camera has moved.
    update(frameDt) {
      const { rain } = weather;
      if (frameDt > 0) {
        velocity.subVectors(camera.position, last).divideScalar(frameDt);
        if (velocity.length() > MAX_CAMERA_SPEED) velocity.copy(cameraVelocity);
        cameraVelocity.lerp(velocity, 1 - Math.exp(-12 * frameDt));
      }
      last.copy(camera.position);
      drops.visible = splashes.visible = rain > 0;
      if (rain === 0) return;

      drops.geometry.instanceCount = Math.ceil(DROPS * rain);
      splashes.geometry.instanceCount = Math.ceil(SPLASHES * rain);
      renderer.getDrawingBufferSize(viewport);
      // Rain has no light of its own: it is a little brighter than the haze behind it.
      const haze = scene.fog?.color;
      color.setRGB(0.05, 0.055, 0.06);
      if (haze) color.add(haze).lerp(WHITE, 0.12 * haze.g + 0.4 * weather.lightning);

      const wind = WIND.rain + (WIND.storm - WIND.rain) * Math.max(0, rain * 2.5 - 1.5);
      velocity.set(wind, -FALL_SPEED, wind * 0.6);
      drift.addScaledVector(velocity, frameDt);
      // Kept small on the CPU: a phone's shader has no digits left for a large sum.
      wrap(drift, BOX);
      dropOffset.subVectors(drift, camera.position);
      wrap(dropOffset, BOX);
      splashOffset.copy(camera.position).negate();
      splashOffset.set(modulo(splashOffset.x, SPLASH_BOX), 0, modulo(splashOffset.z, SPLASH_BOX));
      cycle.value = (cycle.value + frameDt / 0.32) % 1000;
      // What the eye blurs together, seen from the moving camera.
      streak.subVectors(velocity, cameraVelocity).multiplyScalar(1 / 32);
      if (streak.length() > 1.6) streak.setLength(1.6);
    },
    dispose() {
      for (const mesh of [drops, splashes]) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}

const WHITE = new Color(1, 1, 1);

function modulo(v: number, size: number): number {
  return ((v % size) + size) % size;
}
function wrap(v: Vector3, box: Vector3): void {
  v.set(modulo(v.x, box.x), modulo(v.y, box.y), modulo(v.z, box.z));
}

function particles(
  count: number, vertexShader: string, fragmentShader: string, uniforms: Material['uniforms'],
): Mesh<InstancedBufferGeometry, Material> {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute(
    'seed',
    new InstancedBufferAttribute(Float32Array.from({ length: count * 3 }, () => Math.random()), 3),
  );
  const mesh = new Mesh(
    geometry,
    // DoubleSide: a streak turns its back to the camera when its ends change places on the screen.
    new ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: DoubleSide }),
  );
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 1;
  return mesh;
}
