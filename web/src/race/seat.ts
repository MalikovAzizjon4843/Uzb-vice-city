/** The player's place in a room. With the secret it can be taken again after the connection broke. */
export interface Seat {
  readonly cityId: string;
  readonly code: string;
  readonly secret: string;
}

/** Where a tab keeps its seat, so that it survives when a phone loads the page again. */
export interface SeatStore {
  /** The seat, unless it is too old to be still there. */
  load(): Seat | null;
  save(seat: Seat | null): void;
}

const KEY = 'race-seat';
/** As long as the server keeps it. */
const KEPT = 180_000;

/** Of this tab only: another tab is another player. */
export function browserSeat(storage: () => Storage = () => sessionStorage): SeatStore {
  // Storage throws where the browser forbids it. Then a reload loses the seat.
  return {
    load() {
      try {
        const { at, ...seat } = JSON.parse(storage().getItem(KEY) ?? 'null') as Seat & { at: number };
        return Date.now() - at < KEPT ? seat : null;
      } catch {
        return null;
      }
    },
    save(seat) {
      try {
        if (seat) storage().setItem(KEY, JSON.stringify({ ...seat, at: Date.now() }));
        else storage().removeItem(KEY);
      } catch {
        // See above.
      }
    },
  };
}
