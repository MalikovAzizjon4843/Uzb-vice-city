import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { CameraRig } from '../src/camera/cameraRig';
import { createWallCheck } from '../src/camera/wallCheck';
import { headingToYaw } from '../src/contracts';
import { createPhysicsWorld, loadRapier } from '../src/core/physics';

const UP = new Vector3(0, 1, 0);

describe('CameraRig', () => {
  const target = {
    position: new Vector3(),
    quaternion: new Quaternion(),
    velocity: new Vector3(),
    speed: 0,
    heading: 0,
    gear: 0,
    rpm: 0,
    steerAngle: 0,
    wheelsOnGround: 4,
    resets: 0,
    bumps: 0,
    bumpStrength: 0,
    roofTop: new Vector3(0, 1.4, 0),
    bonnetView: new Vector3(0, 1.17, -0.85),
  };
  let camera: PerspectiveCamera;
  let free: number;
  let rig: CameraRig;

  const face = (heading: number): void => {
    target.heading = heading;
    target.quaternion.setFromAxisAngle(UP, headingToYaw(heading));
  };
  const view = (): Vector3 => camera.getWorldDirection(new Vector3());

  beforeEach(() => {
    target.position.set(0, 0, 0);
    target.velocity.set(0, 0, 0);
    target.speed = 0;
    face(0);
    camera = new PerspectiveCamera(60, 1, 0.1, 3000);
    free = 1;
    rig = new CameraRig(camera, target, () => free);
    rig.snap();
  });

  it('chases from behind, whatever the heading', () => {
    expect(camera.position.z).toBeGreaterThan(4);
    face(Math.PI / 2);
    rig.snap();
    expect(camera.position.x).toBeLessThan(-4);
    expect(view().x).toBeGreaterThan(0.9);
  });

  it('turns the short way across north and at the same pace at any frame rate', () => {
    const after = (hz: number): number => {
      face(6.2);
      rig.snap();
      face(0.1);
      for (let i = 0; i < hz / 5; i++) {
        rig.update(1 / hz);
        expect(view().z).toBeLessThan(-0.9);
      }
      return camera.position.x;
    };
    expect(after(30)).toBeCloseTo(after(120), 5);
  });

  it('jumps after a reset, even when the car stays where it was', () => {
    target.resets++;
    face(Math.PI);
    rig.update(1 / 60);
    expect(view().z).toBeGreaterThan(0.9);
  });

  it('comes in front of a wall at once and goes back slowly', () => {
    const open = camera.position.length();
    free = 0.4;
    rig.update(1 / 60);
    const near = camera.position.length();
    expect(near).toBeLessThan(open * 0.7);
    free = 1;
    rig.update(1 / 60);
    expect(camera.position.length()).toBeLessThan(near + 0.5);
    for (let i = 0; i < 300; i++) rig.update(1 / 60);
    expect(camera.position.length()).toBeCloseTo(open, 2);
  });

  it('sits on the bonnet and looks where the car points', () => {
    face(Math.PI / 2);
    rig.setMode('hood');
    expect(view().x).toBeCloseTo(1);
    expect(camera.position.x).toBeGreaterThan(0.5);
  });

  it('keeps the orbit view above the road and within its zoom range', () => {
    rig.setMode('orbit');
    rig.orbitBy(1, -10);
    rig.zoomBy(1000);
    rig.snap();
    expect(camera.position.y).toBeGreaterThan(0.3);
    expect(camera.position.length()).toBeLessThan(26);
  });

  it('widens the view with speed and gives the lens back', () => {
    target.speed = 50;
    rig.update(1 / 60);
    expect(camera.fov).toBeGreaterThan(70);
    rig.restore();
    expect(camera.fov).toBe(60);
  });
});

describe('wall check', () => {
  it('stops in front of a wall and ignores the road', async () => {
    const rapier = await loadRapier();
    const physics = createPhysicsWorld(rapier, { minX: -512, minZ: -512, maxX: 512, maxZ: 512 });
    physics.step();
    const freePath = createWallCheck(rapier, physics);
    expect(freePath(new Vector3(0, 1.25, 508), new Vector3(0, 1.25, 518))).toBeCloseTo(0.37, 2);
    expect(freePath(new Vector3(0, 1.25, 0), new Vector3(0, 0.2, 8))).toBe(1);
    physics.free();
  });
});
