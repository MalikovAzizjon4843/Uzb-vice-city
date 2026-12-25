import './race.css';

export interface Standing {
  readonly name: string;
  readonly color: string;
  readonly me: boolean;
}

export interface RaceReadout {
  readonly big: string;
  /** 1 and up, 0 before the first news from the server. */
  readonly place: number;
  readonly cars: number;
  readonly lap: number;
  readonly laps: number;
  readonly time: string;
  readonly notice: string;
  /** True for a warning, false for good news. */
  readonly alarm: boolean;
}

/** Place, lap, time and the order of the cars. Plain DOM like the HUD. */
export class RaceHud {
  readonly #root = document.createElement('section');
  readonly #big: HTMLElement;
  readonly #place: HTMLElement;
  readonly #of: HTMLElement;
  readonly #lap: HTMLElement;
  readonly #time: HTMLElement;
  readonly #notice: HTMLElement;
  readonly #order: HTMLElement;
  readonly #listeners = new AbortController();
  #shownOrder = '';

  constructor(host: HTMLElement) {
    const root = this.#root;
    root.className = 'race';
    root.setAttribute('aria-label', 'Poyga');
    root.innerHTML = `
      <div class="race-top">
        <div class="race-card"><b class="race-place"></b><span class="race-of"></span><span class="race-lap"></span><span class="race-time"></span></div>
        <div class="race-notice" role="status"></div>
      </div>
      <div class="race-big" role="status"></div>
      <ol class="race-order"></ol>`;
    const get = (name: string): HTMLElement => root.querySelector<HTMLElement>(`.race-${name}`)!;
    this.#big = get('big');
    this.#place = get('place');
    this.#of = get('of');
    this.#lap = get('lap');
    this.#time = get('time');
    this.#notice = get('notice');
    this.#order = get('order');
    const useTouchLayout = (): void => root.classList.add('race-touch');
    if (matchMedia('(pointer: coarse)').matches) useTouchLayout();
    window.addEventListener('touchstart', useTouchLayout, { signal: this.#listeners.signal, passive: true, once: true });
    host.append(root);
  }

  show({ big, place, cars, lap, laps, time, notice, alarm }: RaceReadout): void {
    setText(this.#big, big);
    setText(this.#place, place > 0 ? String(place) : '–');
    setText(this.#of, `/ ${cars}`);
    setText(this.#lap, laps > 1 ? `${lap}/${laps} davra` : '');
    setText(this.#time, time);
    setText(this.#notice, notice);
    this.#notice.classList.toggle('alarm', alarm);
  }

  order(standings: readonly Standing[]): void {
    const key = standings.map((s) => s.name).join('\n');
    if (key === this.#shownOrder) return;
    this.#shownOrder = key;
    this.#order.replaceChildren(
      ...standings.map(({ name, color, me }) => {
        const item = document.createElement('li');
        item.textContent = name;
        item.style.setProperty('--color', color);
        item.classList.toggle('me', me);
        return item;
      }),
    );
  }

  dispose(): void {
    this.#listeners.abort();
    this.#root.remove();
  }
}

/** Writing the same text again would still make the browser lay the page out. */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
