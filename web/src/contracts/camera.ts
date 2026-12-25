import type { GameContext, GameSystem } from './game';
import type { VehicleState } from './vehicle';

/** Owned by web/src/camera. It moves GameContext.camera and nothing else does. */
export const CAMERA_MODES = ['chase', 'hood', 'orbit'] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

export interface CameraApi extends GameSystem {
  readonly mode: CameraMode;
  setMode(mode: CameraMode): void;
  /** Jumps to the target without smoothing, after a spawn or reset. */
  snap(): void;
}

export type CreateCamera = (ctx: GameContext, deps: { readonly target: VehicleState }) => CameraApi;
