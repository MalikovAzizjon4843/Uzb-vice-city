import type * as RapierModule from '@dimforge/rapier3d-compat';
import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { CityConfig } from './city';
import type { QualitySettings } from './quality';
import type { WeatherState } from './weather';

export type Rapier = typeof RapierModule;

/** Everything a module receives when it is created. Modules must not reach for globals instead. */
export interface GameContext {
  readonly city: CityConfig;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly renderer: WebGLRenderer;
  readonly rapier: Rapier;
  /** Shared physics world. Only core steps it. It already holds the ground plane at y = 0. */
  readonly physics: RapierModule.World;
  /** Read it every frame or step. Only web/src/weather changes it. */
  readonly weather: WeatherState;
  /** Changes in place when the player or the frame time picks another level. Read it every frame or step. */
  readonly quality: QualitySettings;
  readonly debug: DebugSink;
}

/**
 * Per simulation step, in this order for all systems: fixedUpdate, physics step, postPhysics.
 * Per rendered frame, after the steps: update.
 */
export interface GameSystem {
  /** `dt` is always FIXED_DT. */
  fixedUpdate?(dt: number): void;
  /** Read body poses here and keep the previous ones for interpolation. */
  postPhysics?(): void;
  /** `alpha` in [0, 1) is how far the frame is between the last two simulation steps. */
  update?(frameDt: number, alpha: number): void;
  /**
   * The game stops or goes on. Neither steps nor frames come in between, so only systems with something that runs
   * by itself, such as sound, need this.
   */
  setPaused?(paused: boolean): void;
  /** Frees GPU resources, colliders, workers and listeners. */
  dispose(): void;
}

/** Extra lines in the ?debug=1 panel. Cheap to call when the panel is closed. */
export interface DebugSink {
  readonly enabled: boolean;
  set(label: string, value: string | number): void;
}

/** Bits for Rapier interaction groups. */
export const CollisionGroup = {
  Ground: 1 << 0,
  Building: 1 << 1,
  Vehicle: 1 << 2,
  Prop: 1 << 3,
  Pedestrian: 1 << 4,
} as const;

/** Packs membership and filter the way Collider.setCollisionGroups and ray casts expect. */
export function collisionGroups(membership: number, filter: number): number {
  return ((membership << 16) | filter) >>> 0;
}
