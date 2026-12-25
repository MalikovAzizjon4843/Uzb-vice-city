package game.server.race;

import java.util.List;

/**
 * A circuit from cities/routes/{cityId}.json, sent to the players as it is.
 *
 * @param length metres of one lap
 * @param line x, z and half the width of the road for each point, one after another
 */
record RaceRoute(
    String id, String name, int laps, double length, double[] line, List<Gate> gates) {

  /**
   * @param s metres along the line
   * @param heading radians, 0 is north and grows clockwise
   */
  record Gate(double s, double x, double z, double heading, double halfWidth) {}

  double totalLength() {
    return length * laps;
  }
}
