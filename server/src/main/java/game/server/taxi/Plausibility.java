package game.server.taxi;

import game.server.progress.Limits;
import java.time.Duration;
import java.util.Set;

/**
 * What a real ride can look like. The game plans the ride and watches the driver, so the server cannot
 * repeat it. It refuses impossible numbers and rides that ended sooner than a car can get there. The
 * limits leave room around 3000 orders planned on each generated city.
 */
final class Plausibility {

  /** Planned rides were 311 m or longer in a straight line. */
  private static final double MIN_STRAIGHT = 250;

  /** One-way streets made the way up to 2136 m longer than the straight line. */
  private static final double MAX_DETOUR = 3000;

  /** Expected seconds per metre, after the fixed part, were 0.10 to 0.38. */
  private static final double MIN_PACE = 0.08;

  private static final double MAX_PACE = 0.45;
  private static final int FIXED_SECONDS = 20;

  /** 20 more at night, 15 more in bad weather. */
  private static final Set<Integer> RATES = Set.of(100, 115, 120, 135);

  /** More than any car's brakes and engine can do, m/s². */
  private static final double ACCELERATION = 10;

  /** Even the fastest driver needs this share of the expected time. */
  private static final double FASTEST_SHARE = 0.15;

  /** The car may stop this far from both stops, metres. */
  private static final double STOP_RADIUS = 8;

  /** The start may be reported late because of the network. */
  private static final double NETWORK_SECONDS = 3;

  static boolean isPossibleOrder(double straight, int distance, int expectedSeconds, int rate) {
    var pace = (expectedSeconds - FIXED_SECONDS) / (double) distance;
    return straight >= MIN_STRAIGHT
        && distance >= straight - 2
        && distance <= straight + MAX_DETOUR
        && pace >= MIN_PACE
        && pace <= MAX_PACE
        && RATES.contains(rate);
  }

  static boolean canHaveArrived(double straight, int expectedSeconds, Duration elapsed) {
    var way = straight - 2 * STOP_RADIUS;
    var top = Limits.TOP_SPEED;
    // From rest to rest, at top speed in between when the way is long enough for it.
    var fastest =
        way < top * top / ACCELERATION
            ? 2 * Math.sqrt(way / ACCELERATION)
            : way / top + top / ACCELERATION;
    var least = Math.max(fastest, FASTEST_SHARE * expectedSeconds) - NETWORK_SECONDS;
    return elapsed.toMillis() / 1000.0 >= least;
  }

  private Plausibility() {}
}
