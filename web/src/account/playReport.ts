import { watch } from 'vue';
import type { Account } from './account';
import type { Server } from './server';

const EVERY_MS = 30_000;

/**
 * Sends the distance that a signed-in player has driven since the game was opened. A guest's driving is not kept,
 * because the server has not seen it.
 */
export function startPlayReport(server: Server, account: Account, cityId: string, metres: () => number): () => void {
  const listeners = new AbortController();
  // One id per player, because a report belongs to whoever is signed in.
  let play: { readonly id: string; readonly nickname: string; readonly from: number } | null = null;
  let sent = -1;

  const report = (): void => {
    const nickname = account.profile.value?.nickname;
    if (!nickname) {
      play = null;
      return;
    }
    if (play?.nickname !== nickname) {
      play = { id: newId(), nickname, from: metres() };
      sent = -1;
    }
    const total = Math.round(metres() - play.from);
    if (total === sent) return;
    sent = total;
    const reported = play;
    void server.savePlay(reported.id, cityId, total).then((r) => {
      // A lost report is repeated next time even if the car has not moved.
      if (!r.ok && play === reported) sent = -1;
    });
  };

  const timer = setInterval(report, EVERY_MS);
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'hidden') report();
    },
    { signal: listeners.signal },
  );
  // At once after signing in, so that the server's clock starts then.
  const unwatch = watch(() => account.profile.value?.nickname, report, { immediate: true });
  return () => {
    unwatch();
    clearInterval(timer);
    listeners.abort();
    report();
  };
}

/** crypto.randomUUID is missing when a phone opens the game over plain http in the local network. */
function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
