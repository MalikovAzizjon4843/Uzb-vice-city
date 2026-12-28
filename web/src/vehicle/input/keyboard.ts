import type { DriveInput, DriveInputSource } from '../../contracts/vehicle';

type Action = 'throttle' | 'brake' | 'left' | 'right' | 'handbrake';

/** Physical keys, so the layout (Latin or Cyrillic) does not matter. */
const KEYS: Readonly<Record<string, Action>> = {
  KeyW: 'throttle',
  ArrowUp: 'throttle',
  KeyS: 'brake',
  ArrowDown: 'brake',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'handbrake',
};
const RESET_KEY = 'KeyR';

export interface KeyboardInput extends DriveInputSource {
  release(): void;
  dispose(): void;
}

export function createKeyboardInput(target: EventTarget, onReset: () => void): KeyboardInput {
  const held = new Set<string>();
  const isHeld = (action: Action): boolean => {
    for (const code of held) if (KEYS[code] === action) return true;
    return false;
  };
  const sampled = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const listeners = new AbortController();
  const { signal } = listeners;

  target.addEventListener(
    'keydown',
    (event) => {
      const e = event as KeyboardEvent;
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (e.code === RESET_KEY && !e.repeat) onReset();
      if (!KEYS[e.code]) return;
      held.add(e.code);
      // Arrows and space would scroll the page or press a focused button.
      e.preventDefault();
    },
    { signal },
  );
  target.addEventListener('keyup', (e) => void held.delete((e as KeyboardEvent).code), { signal });
  // The keyup is lost when the window loses focus, so the car would drive on alone.
  const release = (): void => held.clear();
  target.addEventListener('blur', release, { signal });

  return {
    sample(): DriveInput {
      sampled.throttle = Number(isHeld('throttle'));
      sampled.brake = Number(isHeld('brake'));
      sampled.steer = Number(isHeld('right')) - Number(isHeld('left'));
      sampled.handbrake = isHeld('handbrake');
      return sampled;
    },
    release,
    dispose: () => listeners.abort(),
  };
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as Partial<HTMLElement> | null;
  return el?.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? '');
}
