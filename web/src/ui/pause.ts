import type { Ref } from 'vue';
import { readonly, ref } from 'vue';

export interface Pause {
  /** The game waits for a tap. */
  readonly waiting: Readonly<Ref<boolean>>;
  /** The page went out of sight or came back. */
  hidden(hidden: boolean): void;
  resume(): void;
}

export interface PauseOptions {
  /** A phone waits for a tap: the hands are not back on the wheel yet, and iPhones allow sound again only after one. */
  readonly phone: boolean;
  /** An online race goes on without the player, so it never waits. */
  readonly racing: () => boolean;
  readonly setPaused: (paused: boolean) => void;
}

/** Stops the game while nobody sees it. */
export function createPause({ phone, racing, setPaused }: PauseOptions): Pause {
  const waiting = ref(false);
  const resume = (): void => {
    waiting.value = false;
    setPaused(false);
  };
  return {
    waiting: readonly(waiting),
    hidden(hidden) {
      if (hidden) setPaused(true);
      else if (phone && !racing()) waiting.value = true;
      else resume();
    },
    resume,
  };
}
