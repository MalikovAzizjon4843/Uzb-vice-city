package game.server.race;

import game.server.progress.Limits;
import game.server.race.Track.Place;

/** Drives in a browser. The server only checks that what it reports is possible. */
final class PlayerRacer extends Racer {

  /** Reports may be this much older than their arrival. More would be a way to win time. */
  private static final long MAX_DELAY = 500;

  /**
   * Metres that a car may be ahead of the top speed. It has to cover the return to the road, which
   * puts the car somewhere else at once. In the long run nobody gets around faster than the top
   * speed.
   */
  private static final double LEEWAY = 120;

  /** Null for a guest. */
  final Long accountId;

  boolean left;
  private double allowed = 20;

  PlayerRacer(
      int id, String name, String carId, Long accountId, Track track, Place start, long startsAt) {
    super(id, name, carId, track, start, startsAt);
    this.accountId = accountId;
  }

  /** Returns false when no car could have got there. The car then stays where it was. */
  boolean report(ClientMessage.State state, long now) {
    long time = Math.min(now, Math.max(now - MAX_DELAY, Math.round(state.at())));
    // Before the start, or an older report that came late.
    if (time <= at) return true;
    allowed = Math.min(LEEWAY, allowed + (time - at) / 1000.0 * Limits.TOP_SPEED);
    double distance = Math.hypot(state.x() - x, state.z() - z);
    if (distance > allowed) {
      at = time;
      return false;
    }
    allowed -= distance;
    moveTo(state.x(), state.z(), time);
    heading = state.heading();
    speed = Math.clamp(state.speed(), -Limits.TOP_SPEED, Limits.TOP_SPEED);
    steer = Math.clamp(state.steer(), -1, 1);
    return true;
  }
}
