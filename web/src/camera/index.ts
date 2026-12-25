import type { CreateCamera } from '../contracts/camera';
import { CAMERA_MODES } from '../contracts/camera';
import { createCameraInput } from './cameraInput';
import { CameraRig } from './cameraRig';
import { createWallCheck } from './wallCheck';

export const createCamera: CreateCamera = ({ camera, renderer, physics, rapier }, { target }) => {
  const rig = new CameraRig(camera, target, createWallCheck(rapier, physics));
  const input = createCameraInput(renderer.domElement, {
    next: () => rig.setMode(CAMERA_MODES[(CAMERA_MODES.indexOf(rig.mode) + 1) % CAMERA_MODES.length]!),
    orbit: (yaw, pitch) => {
      if (rig.mode === 'orbit') rig.orbitBy(yaw, pitch);
    },
    zoom: (factor) => {
      if (rig.mode === 'orbit') rig.zoomBy(factor);
    },
  });

  return {
    get mode() {
      return rig.mode;
    },
    setMode: (mode) => rig.setMode(mode),
    snap: () => rig.snap(),
    update: (frameDt) => rig.update(frameDt),
    dispose() {
      input.dispose();
      rig.restore();
    },
  };
};
