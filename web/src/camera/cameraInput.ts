import './camera.css';

const ORBIT_SPEED = 0.006;
const CAMERA_KEY = 'KeyC';

export interface CameraInputHandlers {
  next(): void;
  orbit(yaw: number, pitch: number): void;
  zoom(factor: number): void;
}

/** C or the on-screen button changes the view, dragging turns it, the wheel or a pinch zooms. */
export function createCameraInput(canvas: HTMLElement, handlers: CameraInputHandlers): { dispose(): void } {
  const listeners = new AbortController();
  const { signal } = listeners;
  const host = canvas.parentElement ?? document.body;

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== CAMERA_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      handlers.next();
    },
    { signal },
  );

  const fingers = new Map<number, { x: number; y: number }>();
  const spread = (): number => {
    const [a, b] = [...fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    },
    { signal },
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      const finger = fingers.get(e.pointerId);
      if (!finger) return;
      const before = spread();
      const dx = e.clientX - finger.x;
      const dy = e.clientY - finger.y;
      finger.x = e.clientX;
      finger.y = e.clientY;
      if (fingers.size === 1) handlers.orbit(dx * ORBIT_SPEED, dy * ORBIT_SPEED);
      else if (before > 0 && spread() > 0) handlers.zoom(before / spread());
    },
    { signal },
  );
  canvas.addEventListener('lostpointercapture', (e) => void fingers.delete(e.pointerId), { signal });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      handlers.zoom(Math.exp(e.deltaY * 0.001));
    },
    { signal, passive: false },
  );
  // Otherwise the browser takes the drag for scrolling and cancels it.
  const touchAction = canvas.style.touchAction;
  canvas.style.touchAction = 'none';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'camera-button';
  button.textContent = 'Kamera';
  button.hidden = !matchMedia('(pointer: coarse)').matches;
  window.addEventListener('touchstart', () => (button.hidden = false), { signal, passive: true });
  button.addEventListener('click', () => handlers.next(), { signal });
  host.append(button);

  return {
    dispose() {
      listeners.abort();
      button.remove();
      canvas.style.touchAction = touchAction;
    },
  };
}
