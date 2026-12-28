import type { DriveInput, DriveInputSource } from '../../contracts/vehicle';
import { clamp } from '../math';
import './touch.css';

/** Finger travel from the first touch to full lock, CSS pixels. */
const STEER_TRAVEL = 70;

export interface TouchInput extends DriveInputSource {
  release(): void;
  dispose(): void;
}

/** On-screen controls. They stay hidden until the device proves to have a touch screen in use. */
export function createTouchInput(host: HTMLElement, onReset: () => void): TouchInput {
  const sampled = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const listeners = new AbortController();
  const { signal } = listeners;

  const root = document.createElement('div');
  root.className = 'touch-controls';
  root.hidden = !matchMedia('(pointer: coarse)').matches;
  window.addEventListener('touchstart', () => (root.hidden = false), { signal, passive: true });
  // A long press must not open the browser's menu.
  root.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });

  const steer = document.createElement('div');
  steer.className = 'touch-steer';
  steer.setAttribute('role', 'slider');
  steer.setAttribute('aria-label', 'Rul');
  const knob = document.createElement('span');
  knob.className = 'touch-knob';
  knob.textContent = '◀ ▶';
  steer.append(knob);
  root.append(steer);

  let finger: number | null = null;
  let startX = 0;
  const setSteer = (value: number): void => {
    sampled.steer = value;
    steer.setAttribute('aria-valuenow', value.toFixed(1));
    knob.style.transform = `translateX(${value * STEER_TRAVEL}px)`;
  };
  steer.addEventListener(
    'pointerdown',
    (e) => {
      if (finger !== null) return;
      finger = e.pointerId;
      startX = e.clientX;
      steer.setPointerCapture(e.pointerId);
    },
    { signal },
  );
  steer.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId === finger) setSteer(clamp((e.clientX - startX) / STEER_TRAVEL, -1, 1));
    },
    { signal },
  );
  const straighten = (): void => {
    finger = null;
    setSteer(0);
  };
  onRelease(steer, signal, (e) => {
    if (e.pointerId === finger) straighten();
  });

  const button = (className: string, label: string): HTMLButtonElement => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className;
    el.textContent = label;
    root.append(el);
    return el;
  };
  const lifts = [straighten];
  const hold = (el: HTMLElement, set: (down: boolean) => void): void => {
    el.addEventListener(
      'pointerdown',
      (e) => {
        el.setPointerCapture(e.pointerId);
        el.classList.add('down');
        set(true);
      },
      { signal },
    );
    const lift = (): void => {
      el.classList.remove('down');
      set(false);
    };
    lifts.push(lift);
    onRelease(el, signal, lift);
  };
  hold(button('touch-brake', 'Tormoz'), (down) => (sampled.brake = Number(down)));
  hold(button('touch-gas', 'Gaz'), (down) => (sampled.throttle = Number(down)));
  hold(button('touch-handbrake', "Qo'l tormozi"), (down) => (sampled.handbrake = down));
  button('touch-reset', "Yo'lga qaytish").addEventListener('click', onReset, { signal });

  host.append(root);
  return {
    sample: (): DriveInput => sampled,
    release: () => lifts.forEach((lift) => lift()),
    dispose() {
      listeners.abort();
      root.remove();
    },
  };
}

/** Capture ends on lift, on cancel and when the element goes away, so this one event covers them all. */
function onRelease(el: HTMLElement, signal: AbortSignal, handler: (e: PointerEvent) => void): void {
  el.addEventListener('lostpointercapture', handler, { signal });
}
