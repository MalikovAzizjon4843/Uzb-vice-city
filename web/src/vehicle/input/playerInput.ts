import type { DriveInputSource } from '../../contracts/vehicle';
import { createKeyboardInput } from './keyboard';
import { mergeInput } from './merge';
import { createTouchInput } from './touch';

export interface PlayerInput extends DriveInputSource {
  /** Lets go of everything, for a pause in which the end of a press could get lost. */
  release(): void;
  dispose(): void;
}

/** Keyboard and touch together. */
export function createPlayerInput(host: HTMLElement, onReset: () => void): PlayerInput {
  const keyboard = createKeyboardInput(window, onReset);
  const touch = createTouchInput(host, onReset);
  return {
    sample: () => mergeInput(keyboard.sample(), touch.sample()),
    release() {
      keyboard.release();
      touch.release();
    },
    dispose() {
      keyboard.dispose();
      touch.dispose();
    },
  };
}
