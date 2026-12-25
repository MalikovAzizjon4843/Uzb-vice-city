package game.server.race;

import game.server.race.RaceRoute.Gate;

/** Measures a route: places along it, how fast it can be driven, and where cars start. */
final class Track {

  /** What a driver gets out of a car: m/s² in bends, on the brake and on the throttle, and m/s. */
  record Ability(double cornering, double braking, double throttle, double topSpeed) {}

  /** A good driver. Bots reach a part of it. */
  static final Ability GOOD = new Ability(8, 7, 5, 52);

  /** More than any car of the game can do, also when it cuts corners. */
  static final Ability IMPOSSIBLE = new Ability(26, 14, 10, 68);

  record Place(double x, double z, double heading) {}

  /** The first row stands this far behind the line, the next ones behind it. Metres. */
  private static final double FIRST_ROW = 8;

  private static final double ROW = 9;

  /** Bends are measured over this many points to both sides. */
  private static final int BEND_REACH = 2;

  final RaceRoute route;
  private final int count;
  private final double step;
  private final double[] bend;

  Track(RaceRoute route) {
    this.route = route;
    count = route.line().length / 3;
    step = route.length() / count;
    bend = new double[count];
    for (int i = 0; i < count; i++) {
      var turn = angle(headingBetween(i - BEND_REACH, i), headingBetween(i, i + BEND_REACH));
      bend[i] = turn / (BEND_REACH * step);
    }
  }

  /**
   * @param s metres from the start line, also negative or more than a lap
   * @param side metres to the right of the line
   */
  Place at(double s, double side) {
    int i = index((int) Math.floor(s / step));
    double t = s / step - Math.floor(s / step);
    double x = x(i) + (x(i + 1) - x(i)) * t;
    double z = z(i) + (z(i + 1) - z(i)) * t;
    double from = headingBetween(i - 1, i + 1);
    double heading = from + angle(from, headingBetween(i, i + 2)) * t;
    return new Place(
        x + Math.cos(heading) * side, z + Math.sin(heading) * side, positive(heading));
  }

  double halfWidth(double s) {
    return route.line()[index((int) Math.floor(s / step)) * 3 + 2];
  }

  /** Radians per metre, positive to the right. */
  double signedBend(double s) {
    return bend[index((int) Math.floor(s / step))];
  }

  /** Two cars in a row. */
  Place grid(int slot) {
    return at(gridS(slot), gridSide(slot));
  }

  double gridS(int slot) {
    return -FIRST_ROW - ROW * (slot / 2);
  }

  double gridSide(int slot) {
    double side = halfWidth(gridS(slot)) * 0.45;
    return slot % 2 == 0 ? -side : side;
  }

  /** Highest speed at each point from which the next bends can still be taken. */
  double[] speeds(Ability a) {
    var speeds = new double[count];
    for (int i = 0; i < count; i++) {
      speeds[i] = Math.min(a.topSpeed(), Math.sqrt(a.cornering() / Math.max(Math.abs(bend[i]), 1e-6)));
    }
    // Twice around, because the last bend of a lap is braked for before the start line and the
    // first one after it.
    for (int k = 2 * count - 1; k >= 0; k--) {
      double ahead = speeds[(k + 1) % count];
      int i = k % count;
      speeds[i] = Math.min(speeds[i], Math.sqrt(ahead * ahead + 2 * a.braking() * step));
    }
    return speeds;
  }

  double speedAt(double[] speeds, double s) {
    return speeds[index((int) Math.floor(s / step))];
  }

  /** Time for the whole race from a standing start. */
  double seconds(Ability a) {
    var speeds = speeds(a);
    double seconds = 0;
    double v = 0;
    for (int k = 0; k < count * route.laps(); k++) {
      double next = Math.min(speeds[k % count], Math.sqrt(v * v + 2 * a.throttle() * step));
      seconds += 2 * step / (v + next);
      v = next;
    }
    return seconds;
  }

  /**
   * How much of the way from one place to another is done when it passes the gate, or -1 when it
   * does not. Only the direction of the race counts.
   */
  static double crossing(Gate gate, double x0, double z0, double x1, double z1) {
    double fx = Math.sin(gate.heading());
    double fz = -Math.cos(gate.heading());
    double before = (x0 - gate.x()) * fx + (z0 - gate.z()) * fz;
    double after = (x1 - gate.x()) * fx + (z1 - gate.z()) * fz;
    if (before >= 0 || after < 0) return -1;
    double t = before / (before - after);
    double side = (x0 + (x1 - x0) * t - gate.x()) * -fz + (z0 + (z1 - z0) * t - gate.z()) * fx;
    return Math.abs(side) <= gate.halfWidth() ? t : -1;
  }

  private int index(int i) {
    return Math.floorMod(i, count);
  }

  private double x(int i) {
    return route.line()[index(i) * 3];
  }

  private double z(int i) {
    return route.line()[index(i) * 3 + 1];
  }

  private double headingBetween(int a, int b) {
    return Math.atan2(x(b) - x(a), z(a) - z(b));
  }

  private static double angle(double from, double to) {
    return Math.IEEEremainder(to - from, 2 * Math.PI);
  }

  private static double positive(double heading) {
    return heading < 0 ? heading + 2 * Math.PI : heading % (2 * Math.PI);
  }
}
