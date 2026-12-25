package game.server.race;

import static org.assertj.core.api.Assertions.assertThat;

import game.server.progress.Cities.Bounds;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.json.JsonMapper;

/** Every circuit of every city, without a server and without waiting. */
class RunTest {

  private static final Bounds EVERYWHERE = new Bounds(-1e5, -1e5, 1e5, 1e5);
  private static final long START = 1_000_000;

  static Stream<Track> tracks() throws IOException {
    var routes = new Routes(JsonMapper.shared());
    return Stream.of(new File("../cities/routes").list())
        .map(f -> f.replace(".json", ""))
        .flatMap(routes::of);
  }

  static BotRacer bot(Track track, int slot, double skill) {
    return new BotRacer(100 + slot, "Bot", "lochin", track, slot, START, skill, 0.9, 0.3);
  }

  static PlayerRacer player(Track track, int slot, Long account) {
    return new PlayerRacer(slot, "P", "lochin", account, track, track.grid(slot), START);
  }

  static ClientMessage.State state(Track.Place p, long at) {
    return new ClientMessage.State(at, p.x(), p.z(), p.heading(), 20, 0);
  }

  /** Drives along the line at a constant speed and returns the number of refused reports. */
  static int drive(Run run, PlayerRacer player, double speed) {
    int refused = 0;
    long now = START;
    for (double s = -8; !player.finished(); s += speed / 10) {
      now += 100;
      run.tick(now);
      if (!run.report(player, state(run.track.at(s, 0), now), now)) refused++;
      if (now > START + 3_600_000) throw new AssertionError("never finished");
    }
    return refused;
  }

  @ParameterizedTest
  @MethodSource("tracks")
  void botsStayOnTheRoadAndFinishInOrderOfSkill(Track track) {
    var bots = List.<Racer>of(bot(track, 0, 0.95), bot(track, 1, 0.68));
    var run = new Run(track, new ArrayList<>(bots), EVERYWHERE, START);
    long now = START;
    double fastest = 0;
    while (!bots.stream().allMatch(Racer::finished)) {
      run.tick(now += 66);
      for (var bot : bots) {
        fastest = Math.max(fastest, bot.speed);
        double off = Double.MAX_VALUE;
        for (double s = 0; s < track.route.length(); s += 2) {
          var p = track.at(s, 0);
          double d = Math.hypot(p.x() - bot.x, p.z() - bot.z);
          if (d < off + 1e-9) off = d;
          // Good enough: no point of the line is closer than this step allows.
          if (off < 1) break;
        }
        assertThat(off).isLessThan(12);
      }
      assertThat(now).isLessThan(START + 1_800_000);
    }
    double good = track.seconds(Track.GOOD) * 1000;
    assertThat(bots.get(0).finishedAt).isLessThan(bots.get(1).finishedAt);
    assertThat(bots.get(0).finishedAt - START).isBetween((long) good, (long) (good * 1.5));
    assertThat(fastest).isGreaterThan(18);
  }

  @ParameterizedTest
  @MethodSource("tracks")
  void aPlayerPassesEveryGateAndFinishes(Track track) {
    var player = player(track, 0, 7L);
    var run = new Run(track, List.of(player, bot(track, 1, 0.68)), EVERYWHERE, START);
    assertThat(drive(run, player, 20)).isZero();
    assertThat(player.passed).isEqualTo(track.route.gates().size() * track.route.laps());
    double seconds = (player.finishedAt - START) / 1000.0;
    assertThat(seconds).isBetween(track.route.totalLength() / 21, track.route.totalLength() / 19 + 2);
    assertThat(run.finish()).hasSize(2).allMatch(Racer::finished);
  }

  @ParameterizedTest
  @MethodSource("tracks")
  void jumpsAreRefusedAndTheTopSpeedAllAroundWinsNothing(Track track) {
    var player = player(track, 0, 7L);
    var run = new Run(track, List.of(player, bot(track, 1, 0.68)), EVERYWHERE, START);
    var gate = track.route.gates().get(1);
    var far = new Track.Place(gate.x(), gate.z(), 0);
    if (gate.s() > 150) {
      assertThat(run.report(player, state(far, START + 100), START + 100)).isFalse();
      assertThat(player.passed).isZero();
    }
    var other = player(track, 0, 7L);
    var second = new Run(track, List.of(other, bot(track, 1, 0.68)), EVERYWHERE, START);
    drive(second, other, 69);
    var order = second.finish();
    assertThat(other.finished()).isFalse();
    assertThat(Prizes.of(order, track.route.totalLength())).isEmpty();
  }

  @ParameterizedTest
  @MethodSource("tracks")
  void theGridIsBehindTheStartWithRoomForEveryCar(Track track) {
    var places = Stream.iterate(0, i -> i + 1).limit(Room.MAX_RACERS).map(track::grid).toList();
    var start = track.route.gates().getFirst();
    for (var a : places) {
      double ahead =
          (a.x() - start.x()) * Math.sin(start.heading())
              - (a.z() - start.z()) * Math.cos(start.heading());
      assertThat(ahead).isNegative();
      for (var b : places) {
        if (a != b) assertThat(Math.hypot(a.x() - b.x(), a.z() - b.z())).isGreaterThan(2.4);
      }
    }
  }

  @ParameterizedTest
  @MethodSource("tracks")
  void prizesCountTheCarsBehind(Track track) {
    var first = player(track, 0, 1L);
    var guest = player(track, 1, null);
    var last = player(track, 2, 2L);
    first.finishedAt = START + 1;
    guest.finishedAt = START + 2;
    last.finishedAt = START + 3;
    assertThat(Prizes.of(List.of(first, guest, last), 3_000))
        .isEqualTo(Map.of(0, Prizes.FOR_BOT + Prizes.FOR_PLAYER));
  }
}
