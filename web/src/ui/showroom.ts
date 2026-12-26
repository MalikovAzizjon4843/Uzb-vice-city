import {
  ACESFilmicToneMapping, CircleGeometry, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, MeshStandardMaterial,
  PCFSoftShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three';
import type { CarModel, CarPose } from '../vehicle/carModel';
import { createCarModel } from '../vehicle/carModel';
import type { Car } from '../vehicle/cars';
import { SkyReflections } from '../world/reflections';

export interface Showroom {
  /** `paint` in sRGB hex. */
  show(car: Car, paint: number): void;
  dispose(): void;
}

/** Radians per second while nobody touches the car, and per pixel of a drag. */
const IDLE_TURN = 0.35;
const DRAG_TURN = 0.011;
/** The car waits this long after a drag, seconds. */
const REST = 4;
const LOWEST = 0.06;
const HIGHEST = 0.75;

/**
 * One car on a turntable for the garage, with a renderer of its own that lives as long as the tab is open. Loaded on
 * demand, because it brings three.js along.
 */
export function createShowroom(canvas: HTMLCanvasElement): Showroom {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const sun = new Vector3(-0.5, 0.62, 0.6).normalize();
  const top = new Color(0x3f7fc4), horizon = new Color(0xcddade), sunColor = new Color(0xffdfb6);
  const reflections = new SkyReflections(renderer);
  reflections.paint({ top, horizon, sun, sunColor, darkness: 0 });

  const scene = new Scene();
  scene.fog = new Fog(0x18222e, 60, 90);
  const light = new DirectionalLight(sunColor, 3.4);
  light.position.copy(sun).multiplyScalar(12);
  light.castShadow = true;
  Object.assign(light.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.normalBias = 0.02;
  const table = new Mesh(new CircleGeometry(3.3, 64).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x4a5663, roughness: 0.9 }));
  table.receiveShadow = true;
  // The contact shadow of the car is painted on it, like on a street.
  table.renderOrder = -20;
  const turntable = new Group();
  scene.add(new HemisphereLight(horizon, 0x8f8a78, 1.7), light, table, turntable);

  const camera = new PerspectiveCamera(28, 2, 0.1, 100);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Seen from behind at an angle first: that is how the player will see it.
  let turn = 0.65;
  let tilt = 0.2;
  let rest = 0;
  let dirty = true;
  let shown: { car: Car; model: CarModel } | null = null;

  const listeners = new AbortController();
  const { signal } = listeners;
  let grabbed: number | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    grabbed = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
  }, { signal });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== grabbed) return;
    turn += e.movementX * DRAG_TURN;
    tilt = Math.min(HIGHEST, Math.max(LOWEST, tilt + e.movementY * DRAG_TURN * 0.5));
    rest = REST;
    dirty = true;
  }, { signal });
  for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, () => (grabbed = null), { signal });
  canvas.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowLeft' ? -0.2 : e.key === 'ArrowRight' ? 0.2 : 0;
    if (step === 0) return;
    e.preventDefault();
    turn += step;
    rest = REST;
    dirty = true;
  }, { signal });

  const resize = (): void => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    rest = Math.max(0, rest - dt);
    if (!still && grabbed === null && rest === 0) {
      turn += IDLE_TURN * dt;
      dirty = true;
    }
    if (!dirty || !shown) return;
    dirty = false;
    turntable.rotation.y = turn;
    // Far enough for a long car seen from its side.
    const away = 2.9 / Math.tan((camera.fov * Math.PI) / 360) / Math.min(2, camera.aspect);
    camera.position.set(0, 0.6 + Math.sin(tilt) * away, Math.cos(tilt) * away);
    camera.lookAt(0, 0.62, 0);
    renderer.render(scene, camera);
  });

  return {
    show(car, paint) {
      if (shown?.car === car) shown.model.setPaint(paint);
      else {
        shown?.model.dispose();
        const model = createCarModel(car, { paint, reflections: reflections.texture });
        model.apply(parked(car));
        turntable.add(model.root);
        shown = { car, model };
      }
      dirty = true;
    },
    dispose() {
      listeners.abort();
      observer.disconnect();
      renderer.setAnimationLoop(null);
      shown?.model.dispose();
      table.geometry.dispose();
      table.material.dispose();
      light.dispose();
      reflections.dispose();
      renderer.dispose();
      // Browsers allow only a few contexts and do not wait for the garbage collector.
      renderer.forceContextLoss();
    },
  };
}

function parked({ spec }: Car): CarPose {
  const { halfTrack: x, halfWheelbase: z, wheelRadius: y } = spec;
  const wheels = [[-x, -z], [x, -z], [-x, z], [x, z]].map(([wx, wz]) => ({ x: wx!, y, z: wz!, spin: 0.3 }));
  return { wheels, steerAngle: 0.25, braking: false, reversing: false, lights: false, left: false, right: false, pitch: 0, roll: 0, heave: 0 };
}
