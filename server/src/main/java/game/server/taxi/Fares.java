package game.server.taxi;

/**
 * Prices and stars, the same as web/src/taxi/fare.ts. api/taxi-fares.json has examples that tests of
 * both sides check.
 */
final class Fares {

  /** What the server knows about the order: planned metres by road, seconds, and percent. */
  record Order(long distance, long expectedSeconds, long rate) {}

  record Conduct(boolean completed, long seconds, long hits, long harshSeconds, long speedingSeconds) {}

  record Receipt(int stars, long fare, long tip) {}

  private static final long ROUND_TO = 500;

  /** Tip in percent of the fare for 1 to 5 stars. */
  private static final int[] TIPS = {0, 0, 0, 5, 15};

  static Receipt settle(Order order, Conduct conduct) {
    if (!conduct.completed) return new Receipt(1, 0, 0);
    var fare = fare(order);
    var stars = stars(order, conduct);
    return new Receipt(stars, fare, fare * TIPS[stars - 1] / (100 * 100) * 100);
  }

  private static long fare(Order o) {
    // In 1/6000 so'm, the smallest unit in which metres and seconds are both whole.
    var exact = (6000L * 6000 + 3000L * 6 * o.distance + 500L * 100 * o.expectedSeconds) * o.rate;
    return exact / (6000 * 100 * ROUND_TO) * ROUND_TO;
  }

  /** Complaints are in percent of one star. */
  private static int stars(Order order, Conduct c) {
    var late = Math.max(0, c.seconds - order.expectedSeconds) * 10 / order.expectedSeconds;
    var complaints =
        75 * c.hits
            + Math.min(150, 10 * Math.max(0, c.harshSeconds - 6))
            + Math.min(100, 4 * c.speedingSeconds)
            + Math.min(200, 20 * late);
    return (int) Math.max(1, 5 - (complaints + 50) / 100);
  }

  private Fares() {}
}
