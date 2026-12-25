package game.server.race;

import game.server.race.RaceRoute.Gate;
import game.server.race.Track.Place;

/** One car in a race and how far it has come. Times are milliseconds of the server's clock. */
abstract sealed class Racer permits PlayerRacer, BotRacer {

  final int id;
  final String name;
  final String carId;
  protected final Track track;

  double x;
  double z;
  double heading;
  double speed;
  double steer;
  long at;

  /** Gates since the start. */
  int passed;

  /** 0 until the car has finished. */
  long finishedAt;

  Racer(int id, String name, String carId, Track track, Place start, long startsAt) {
    this.id = id;
    this.name = name;
    this.carId = carId;
    this.track = track;
    x = start.x();
    z = start.z();
    heading = start.heading();
    at = startsAt;
  }

  boolean finished() {
    return finishedAt > 0;
  }

  /** Metres to the next gate in a straight line. */
  double toNextGate() {
    var gate = nextGate();
    return Math.hypot(gate.x() - x, gate.z() - z);
  }

  /** The start line does not count at the start, only at the end of each lap. */
  private Gate nextGate() {
    var gates = track.route.gates();
    return gates.get((passed + 1) % gates.size());
  }

  /** Moves the car and counts the gates on the way. */
  protected void moveTo(double toX, double toZ, long time) {
    int all = track.route.gates().size() * track.route.laps();
    while (!finished()) {
      double done = Track.crossing(nextGate(), x, z, toX, toZ);
      if (done < 0) break;
      passed++;
      if (passed == all) finishedAt = at + Math.round((time - at) * done);
    }
    x = toX;
    z = toZ;
    at = time;
  }
}
