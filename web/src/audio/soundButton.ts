import './audio.css';

const SOUND_KEY = 'KeyM';
const STORAGE_KEY = 'sound';
const SPEAKER = '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>';
const ICON_ON = `${SPEAKER}<path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>`;
const ICON_OFF = `${SPEAKER}<path d="m16.5 9.5 5 5m0-5-5 5"/>`;

export interface SoundButton {
  readonly on: boolean;
  dispose(): void;
}

/** The button and the M key. The choice is remembered for the next visit. */
export function createSoundButton(host: HTMLElement, changed: (on: boolean) => void): SoundButton {
  const listeners = new AbortController();
  const { signal } = listeners;
  let on = readChoice();
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sound-button';
  const show = (): void => {
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${on ? ICON_ON : ICON_OFF}</svg>`;
    button.title = on ? "Ovozni o'chirish (M)" : 'Ovozni yoqish (M)';
    button.setAttribute('aria-label', on ? "Ovozni o'chirish" : 'Ovozni yoqish');
  };
  const toggle = (): void => {
    on = !on;
    saveChoice(on);
    show();
    changed(on);
  };
  show();
  button.addEventListener(
    'click',
    () => {
      toggle();
      // Otherwise the space bar would press it again instead of pulling the handbrake.
      button.blur();
    },
    { signal },
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== SOUND_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      toggle();
    },
    { signal },
  );
  host.append(button);
  return {
    get on() {
      return on;
    },
    dispose() {
      listeners.abort();
      button.remove();
    },
  };
}

// Storage throws when the browser blocks it. The sound then simply starts switched on.
function readChoice(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}
function saveChoice(on: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // Nothing to do: the choice lasts until the page is closed.
  }
}
