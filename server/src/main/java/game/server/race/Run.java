package game.server.race;

import game.server.progress.Cities.Bounds;
import game.server.race.ServerMessage.CarPosition;
import game.server.race.ServerMessage.RacerInfo;
import game.server.race.Track.Place;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

/** One race from the grid to the results. Knows nothing about connections. */
final class Run {

  /** After the first player has finished, the others have this long. */
  static final long CLOSING = 60_000;

  /** A race that nobody finishes ends after this many times the time of a good driver. */
  private static final double PATIENCE = 4;

  private static final Comparator<Racer> ORDER =
      Comparator.comparing((Racer r) -> !r.finished())
          .thenComparingLong(r -> r.finishedAt)
          .thenComparingInt(r -> -r.passed)
          .thenComparingDouble(Racer::toNextGate);

  final UUID id = UUID.randomUUID();
  final Track track;
  final long startsAt;
  private final List<Racer> racers;
  private final Bounds bounds;
  private long closesAt;
  private boolean closing;

  /**
   * @param racers in the order of the grid
   */
  Run(Track track, List<Racer> racers, Bounds bounds, long startsAt) {
    this.track = track;
    this.racers = new ArrayList<>(racers);
    this.bounds = bounds;
    this.startsAt = startsAt;
    closesAt = startsAt + Math.round(track.seconds(Track.GOOD) * PATIENCE * 1000);
  }

  /** Returns false when the player's car has to go back to where the server has it. */
  boolean report(PlayerRacer player, ClientMessage.State state, long now) {
    if (!state.isFinite()) return false;
    if (now < startsAt) return true;
    if (!bounds.contains(state.x(), state.z())) return false;
    return player.report(state, now);
  }

  /** Somebody who leaves after the finish keeps the place. */
  void leave(PlayerRacer player) {
    player.left = true;
    if (!player.finished()) racers.remove(player);
  }

  void tick(long now) {
    for (var racer : racers) if (racer instanceof BotRacer bot) bot.driveUntil(now);
    if (!closing && players().anyMatch(Racer::finished)) {
      closing = true;
      closesAt = Math.min(closesAt, now + CLOSING);
    }
  }

  /** True after the first player has finished. */
  boolean closing() {
    return closing;
  }

  long closesAt() {
    return closesAt;
  }

  boolean over(long now) {
    return now >= closesAt || players().allMatch(Racer::finished);
  }

  /** The leader comes first. */
  List<CarPosition> positions() {
    return racers.stream()
        .filter(r -> !(r instanceof PlayerRacer p && p.left))
        .sorted(ORDER)
        .map(
            r ->
                new CarPosition(
                    r.id,
                    r.at,
                    round(r.x, 100),
                    round(r.z, 100),
                    round(r.heading, 1000),
                    round(r.speed, 100),
                    round(r.steer, 100),
                    r.passed,
                    r.finished()))
        .toList();
  }

  /** Where the cars are now, for who comes back in the middle. Those that have left keep the old place. */
  List<Place> placesOf(List<RacerInfo> infos, List<Place> old) {
    var places = new ArrayList<>(old);
    for (int i = 0; i < places.size(); i++) {
      int id = infos.get(i).id();
      for (var r : racers) if (r.id == id) places.set(i, new Place(r.x, r.z, r.heading));
    }
    return places;
  }

  /** The final order. Bots that are still on their way get the time they would have needed. */
  List<Racer> finish() {
    long fastest = startsAt + Math.round(track.seconds(Track.IMPOSSIBLE) * 1000);
    for (var racer : racers) {
      if (racer instanceof BotRacer bot) bot.driveToTheEnd();
      // Faster than any car: whoever sent this does not play the game.
      else if (racer.finished() && racer.finishedAt < fastest) racer.finishedAt = 0;
    }
    return racers.stream().sorted(ORDER).toList();
  }

  private Stream<Racer> players() {
    return racers.stream().filter(PlayerRacer.class::isInstance);
  }

  private static double round(double v, int steps) {
    return Math.rint(v * steps) / steps;
  }
}
