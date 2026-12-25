import './panel.css';
import type { Action, PanelButton, PanelText } from './panelText';

/** Physical keys. T works whenever starting or ending work is offered. */
const KEYS: Readonly<Record<Action, { readonly code: string; readonly label: string }>> = {
  start: { code: 'KeyT', label: 'T' },
  end: { code: 'KeyT', label: 'T' },
  accept: { code: 'KeyE', label: 'E' },
  cancel: { code: 'KeyX', label: 'X' },
};
const TURNS = {
  right: 'M7 21V12a3 3 0 0 1 3-3h9m-4-4 4 4-4 4',
  left: 'M17 21V12a3 3 0 0 0-3-3H5m4-4L5 9l4 4',
  back: 'M17 21V9a5 5 0 0 0-10 0v8m-4-4 4 4 4-4',
} as const;

export interface TaxiPanel {
  show(text: PanelText): void;
  dispose(): void;
}

/** Plain DOM like the HUD, because distances change while driving. */
export function createTaxiPanel(host: HTMLElement, onAction: (action: Action) => void): TaxiPanel {
  const listeners = new AbortController();
  const { signal } = listeners;
  const root = document.createElement('section');
  root.className = 'taxi';
  root.setAttribute('aria-label', 'Taksi');
  root.innerHTML = `
    <div class="taxi-card">
      <svg class="taxi-turn" viewBox="0 0 24 24" aria-hidden="true"><path/></svg>
      <span class="taxi-title" role="status"></span><span class="taxi-price"></span>
      <span class="taxi-stars" role="img"></span>
      <span class="taxi-detail"></span>
      <span class="taxi-alert" role="status"></span>
    </div>
    <div class="taxi-actions">
      <button type="button" class="taxi-primary"><span></span><kbd></kbd></button>
      <button type="button"><span></span><kbd></kbd></button>
    </div>`;
  const get = <T extends Element>(selector: string): T => root.querySelector<T>(selector)!;
  const card = get<HTMLElement>('.taxi-card');
  const turn = get<SVGElement>('.taxi-turn');
  const arrow = get<SVGPathElement>('.taxi-turn path');
  const title = get<HTMLElement>('.taxi-title');
  const price = get<HTMLElement>('.taxi-price');
  const stars = get<HTMLElement>('.taxi-stars');
  const detail = get<HTMLElement>('.taxi-detail');
  const alert = get<HTMLElement>('.taxi-alert');
  const [primary, secondary] = [...root.querySelectorAll('button')] as [HTMLButtonElement, HTMLButtonElement];

  const useTouchLayout = (): void => root.classList.add('taxi-touch');
  if (matchMedia('(pointer: coarse)').matches) useTouchLayout();
  window.addEventListener('touchstart', useTouchLayout, { signal, passive: true, once: true });

  const offered = new Map<HTMLButtonElement, Action | null>([[primary, null], [secondary, null]]);
  for (const button of offered.keys()) {
    button.addEventListener(
      'click',
      () => {
        const action = offered.get(button);
        if (action) onAction(action);
        // Otherwise the space bar would press it again instead of pulling the handbrake.
        button.blur();
      },
      { signal },
    );
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      const action = [...offered.values()].find((a) => a && KEYS[a].code === e.code);
      if (action) onAction(action);
    },
    { signal },
  );

  const showButton = (button: HTMLButtonElement, content: PanelButton | null): void => {
    setHidden(button, !content);
    offered.set(button, content?.action ?? null);
    if (!content) return;
    setText(button.firstElementChild!, content.label);
    setText(button.lastElementChild!, KEYS[content.action].label);
  };
  host.append(root);

  return {
    show(text) {
      setHidden(card, text.title === '');
      setHidden(turn, !text.turn);
      if (text.turn && arrow.getAttribute('d') !== TURNS[text.turn]) arrow.setAttribute('d', TURNS[text.turn]);
      setText(title, text.title);
      setText(price, text.price);
      setHidden(stars, text.stars === 0);
      if (setText(stars, '★'.repeat(text.stars) + '☆'.repeat(5 - text.stars))) stars.setAttribute('aria-label', `5 dan ${text.stars}`);
      for (const [el, value] of [[detail, text.detail], [alert, text.alert]] as const) {
        setHidden(el, value === '');
        setText(el, value);
      }
      showButton(primary, text.primary);
      showButton(secondary, text.secondary);
    },
    dispose() {
      listeners.abort();
      root.remove();
    },
  };
}

/** Writing the same value again would still make the browser lay the page out. */
function setText(el: Element, text: string): boolean {
  if (el.textContent === text) return false;
  el.textContent = text;
  return true;
}
function setHidden(el: Element, hidden: boolean): void {
  if (el.hasAttribute('hidden') !== hidden) el.toggleAttribute('hidden', hidden);
}
