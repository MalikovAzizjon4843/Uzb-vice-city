package game.server.race;

import game.server.garage.CarCatalogue;
import game.server.progress.Cities.Bounds;
import game.server.race.ServerMessage.RacerInfo;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;
import java.util.random.RandomGenerator;

/** Players who race together, again and again. Belongs to the thread of {@link RaceHall}. */
final class Room {

  static final int MAX_RACERS = 10;

  private static final List<String> BOT_NAMES =
      List.of(
          "Jasur", "Malika", "Sardor", "Nilufar", "Bobur", "Zilola", "Otabek", "Kamola", "Rustam",
          "Sevara", "Farruh", "Madina", "Ulug'bek", "Shahnoza", "Doniyor", "Gulnora");

  /** The best bot drives a little worse than a good driver, the worst one much. */
  private static final double BEST_SKILL = 0.95;

  private static final double WORST_SKILL = 0.68;

  final String code;
  final String cityId;
  final List<Connection> players = new ArrayList<>();
  Track track;
  int bots;
  boolean open;

  /** Null between races. */
  Run run;

  /** The race is over and the prizes are on their way to the wallets. */
  boolean paying;

  boolean closingSent;

  /** What the players of the current run got at its start. */
  ServerMessage.Start start;

  /** Of the last race, for who was away when it ended. */
  ServerMessage.Results results;

  private int nextId = 1;

  Room(String code, String cityId) {
    this.code = code;
    this.cityId = cityId;
  }

  /** The one who has been here longest. */
  Connection host() {
    return players.getFirst();
  }

  void add(Connection player) {
    player.room = this;
    player.id = nextId++;
    players.add(player);
  }

  void remove(Connection player) {
    leaveRun(player);
    players.remove(player);
    player.room = null;
    player.seat = null;
  }

  /** The player stays in the room. */
  void leaveRun(Connection player) {
    if (run != null && player.racer != null) run.leave(player.racer);
    player.racer = null;
  }

  /** The same player with a new connection. Everything stays as it was, also who is the host. */
  void replace(Connection old, Connection next) {
    players.set(players.indexOf(old), next);
    next.room = this;
    next.id = old.id;
    next.seat = old.seat;
    next.racer = old.racer;
    next.name = old.name;
    old.room = null;
    old.seat = null;
    old.racer = null;
  }

  /** Puts players and bots on the grid in a random order. */
  List<Racer> startRun(Bounds bounds, long startsAt, RandomGenerator random) {
    // Whoever is away now would only stand in the way. The seat in the room stays.
    var present = players.stream().filter(p -> !p.gone).toList();
    int count = Math.min(MAX_RACERS, present.size() + bots);
    var slots = new ArrayList<Integer>();
    for (int i = 0; i < count; i++) slots.add(i);
    Collections.shuffle(slots, Random.from(random));

    var racers = new Racer[count];
    int n = 0;
    for (var p : present) {
      int slot = slots.get(n++);
      p.racer =
          new PlayerRacer(p.id, p.name, p.carId, p.accountId, track, track.grid(slot), startsAt);
      racers[slot] = p.racer;
    }
    var names = new ArrayList<>(BOT_NAMES);
    Collections.shuffle(names, Random.from(random));
    var cars = CarCatalogue.ids();
    int botCount = count - n;
    for (int i = 0; i < botCount; i++) {
      double share = botCount == 1 ? 0.5 : (double) i / (botCount - 1);
      double skill = BEST_SKILL + (WORST_SKILL - BEST_SKILL) * share;
      int slot = slots.get(n++);
      racers[slot] =
          new BotRacer(
              nextId++,
              names.get(i),
              cars.get(random.nextInt(cars.size())),
              track,
              slot,
              startsAt,
              skill,
              random.nextDouble(-0.9, 0.9),
              random.nextDouble(0.15, 0.7));
    }
    var grid = List.of(racers);
    run = new Run(track, grid, bounds, startsAt);
    closingSent = false;
    return grid;
  }

  List<RacerInfo> racers() {
    return players.stream().map(p -> new RacerInfo(p.id, p.name, p.carId, false)).toList();
  }
}
