import type { QualityChoice, QualityName, QualitySettings } from '../contracts/quality';
import { AUTO_NAMES, QUALITY_LEVELS, QUALITY_NAMES } from '../contracts/quality';

const STORAGE_KEY = 'quality';
/** Frames that are looked at together. */
const WINDOW = 90;
/** Slower than this on average is too slow: 45 pictures a second. */
const SLOW_MS = 22;
/** As fast as an ordinary screen shows pictures. More cannot be seen from outside. */
const FAST_MS = 17.6;
/** After a change new shaders and buffers are made, which says nothing about the level. */
const SETTLE_MS = 2500;
/** Good for this long before a higher level is tried. */
const CLIMB_MS = 9000;
/** A level that was too slow is not tried again for this long, and twice as long after each failure. */
const FIRST_BAN_MS = 60_000;
/** A gap like this is a hidden tab or a stalled computer, not a slow picture. */
const GAP_MS = 400;

/** Finds the highest level below Ultra that this computer draws smoothly. Goes down at once and up with patience. */
export class AutoQuality {
  #level: number;
  #frames: number[] = [];
  #clock = 0;
  #changedAt = 0;
  #goodSince = 0;
  readonly #bans = AUTO_NAMES.map(() => ({ until: 0, length: FIRST_BAN_MS }));

  constructor(start: QualityName) {
    const level = (AUTO_NAMES as readonly QualityName[]).indexOf(start);
    this.#level = level < 0 ? AUTO_NAMES.length - 1 : level;
  }

  get level(): QualityName {
    return AUTO_NAMES[this.#level]!;
  }

  /** Time since the last frame. True when the level has changed. */
  frame(ms: number): boolean {
    if (ms <= 0 || ms > GAP_MS) return false;
    this.#clock += ms;
    if (this.#clock - this.#changedAt < SETTLE_MS) {
      this.#goodSince = this.#clock;
      return false;
    }
    this.#frames.push(ms);
    if (this.#frames.length < WINDOW) return false;
    // Loading a block makes a few slow frames on any level, so the slowest tenth does not count.
    const sorted = this.#frames.sort((a, b) => a - b).slice(0, Math.floor(WINDOW * 0.9));
    this.#frames = [];
    const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    if (mean > FAST_MS) this.#goodSince = this.#clock;

    if (mean > SLOW_MS && this.#level > 0) {
      const ban = this.#bans[this.#level]!;
      ban.until = this.#clock + ban.length;
      ban.length *= 2;
      return this.#move(-1);
    }
    const next = this.#bans[this.#level + 1];
    if (next && this.#clock - this.#goodSince >= CLIMB_MS && this.#clock >= next.until) return this.#move(1);
    return false;
  }

  #move(by: 1 | -1): true {
    this.#level += by;
    this.#changedAt = this.#goodSince = this.#clock;
    return true;
  }
}

/** Where the choice is kept. A browser may forbid it, and then every visit begins with "auto". */
export interface QualityStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const isName = (value: unknown): value is QualityName => QUALITY_NAMES.includes(value as QualityName);

/** Where "auto" begins. */
export interface FirstLevel {
  readonly level: QualityName;
  /** Also when it found another one last time. */
  readonly always: boolean;
}

/** The level in use. `settings` changes in place, so everybody can keep a reference to it. */
export class Quality {
  readonly settings: { -readonly [K in keyof QualitySettings]: QualitySettings[K] };
  readonly #store: QualityStore | null;
  readonly #changed: (name: QualityName) => void;
  #choice: QualityChoice = 'auto';
  #auto: AutoQuality;

  constructor(store: QualityStore | null, first: FirstLevel, changed: (name: QualityName) => void) {
    this.#store = store;
    this.#changed = changed;
    const [choice, last] = this.#read();
    this.#choice = choice;
    this.#auto = new AutoQuality(first.always ? first.level : (last ?? first.level));
    this.settings = { ...QUALITY_LEVELS[choice === 'auto' ? this.#auto.level : choice] };
  }

  get choice(): QualityChoice {
    return this.#choice;
  }

  set choice(choice: QualityChoice) {
    if (choice === this.#choice) return;
    // Automatic goes on from what the player sees now.
    if (choice === 'auto') this.#auto = new AutoQuality(this.settings.name);
    this.#choice = choice;
    this.#apply(choice === 'auto' ? this.#auto.level : choice);
  }

  frame(ms: number): void {
    if (this.#choice === 'auto' && this.#auto.frame(ms)) this.#apply(this.#auto.level);
  }

  #apply(name: QualityName): void {
    Object.assign(this.settings, QUALITY_LEVELS[name]);
    try {
      this.#store?.setItem(STORAGE_KEY, `${this.#choice} ${name}`);
    } catch {
      // Full or forbidden.
    }
    this.#changed(name);
  }

  /** The choice, and what "auto" found last time. */
  #read(): [QualityChoice, QualityName | null] {
    let saved: string | null = null;
    try {
      saved = this.#store?.getItem(STORAGE_KEY) ?? null;
    } catch {
      // Forbidden.
    }
    const [choice, name] = (saved ?? '').split(' ');
    return [choice !== 'auto' && isName(choice) ? choice : 'auto', isName(name) ? name : null];
  }
}
