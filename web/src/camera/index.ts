import { Vector3 } from 'three';
import type { CameraMode, CreateCamera } from '../contracts/camera';

/** PLACEHOLDER for stage 1C: a fixed offset behind the target, the same in every mode. */
export const createCamera: CreateCamera = ({ camera }, { target }) => {
  const offset = new Vector3();
  let mode: CameraMode = 'chase';
  const place = (): void => {
    offset.set(0, 4, 10).applyQuaternion(target.quaternion);
    camera.position.copy(target.position).add(offset);
    camera.lookAt(target.position);
  };
  return {
    get mode() {
      return mode;
    },
    setMode(next) {
      mode = next;
    },
    snap: place,
    update: place,
    dispose: () => {},
  };
};
