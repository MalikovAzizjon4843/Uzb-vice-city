/** Follows the server's clock with the help of pings. Local times are from performance.now(). */
export class ServerClock {
  #offset: number | null = null;
  #bestTrip = Infinity;

  /** `sent` and `received` are local, `server` is what the server's clock said in between. */
  sample(sent: number, received: number, server: number): void {
    const trip = received - sent;
    // The quickest answer has the least room for an error. It is forgotten slowly, because clocks drift.
    this.#bestTrip += 0.5;
    if (this.#offset !== null && trip > this.#bestTrip) return;
    this.#bestTrip = trip;
    this.#offset = server - (sent + received) / 2;
  }

  /** For a new connection, or after the phone has slept: the next sample counts, whatever it is. */
  startAgain(): void {
    this.#bestTrip = Infinity;
  }

  /** The server's time at a local time. Before the first sample it is this computer's own clock. */
  at(local: number): number {
    return local + (this.#offset ?? Date.now() - performance.now());
  }
}
