package game.server.race;

import game.server.account.Profiles;
import game.server.api.ApiException;
import game.server.progress.Cities;
import game.server.race.ServerMessage.Closing;
import game.server.race.ServerMessage.Lobby;
import game.server.race.ServerMessage.Moved;
import game.server.race.ServerMessage.Pong;
import game.server.race.ServerMessage.Positions;
import game.server.race.ServerMessage.Problem;
import game.server.race.ServerMessage.RaceInfo;
import game.server.race.ServerMessage.RacerInfo;
import game.server.race.ServerMessage.Result;
import game.server.race.ServerMessage.Results;
import game.server.race.ServerMessage.RoomInfo;
import game.server.race.ServerMessage.RoomState;
import game.server.race.ServerMessage.Start;
import game.server.race.Track.Place;
import jakarta.annotation.PreDestroy;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import tools.jackson.databind.ObjectWriter;
import tools.jackson.databind.json.JsonMapper;

/**
 * All rooms and races. One thread owns them, so nothing here needs a lock, and nothing here may
 * wait for the network or the database. Rooms are kept in memory and end with the server.
 */
@Component
class RaceHall {

  private static final Logger log = LoggerFactory.getLogger(RaceHall.class);

  private static final long TICK_MILLIS = 66;

  /** From the host's click to the start: everybody has to load the streets around the grid. */
  static final long COUNTDOWN = 9_000;

  /** A page that is still open says something at least this often, also in a background tab. */
  private static final long SILENCE = 90_000;

  private static final int MAX_CONNECTIONS = 500;

  /** Without letters and digits that look alike. */
  private static final String CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  private static final int CODE_LENGTH = 5;

  /** Mostly good weather, never fog: at 180 km/h nobody would see the next bend. */
  private static final List<String> WEATHER =
      List.of("clear", "clear", "clear", "cloudy", "cloudy", "rain", "storm", "dust");

  private final Routes routes;
  private final Cities cities;
  private final Profiles profiles;
  private final Prizes prizes;
  private final Clock clock;
  private final ObjectWriter json;
  private final SecureRandom random = new SecureRandom();

  private final Set<Connection> connections = new HashSet<>();
  private final Map<String, Room> rooms = new HashMap<>();
  /** Cities whose list of rooms has changed since the last tick. */
  private final Set<String> changedCities = new HashSet<>();

  private final ScheduledExecutorService loop =
      Executors.newSingleThreadScheduledExecutor(
          Thread.ofPlatform().name("race-hall").daemon().factory());

  RaceHall(
      Routes routes, Cities cities, Profiles profiles, Prizes prizes, Clock clock, JsonMapper json) {
    this.routes = routes;
    this.cities = cities;
    this.profiles = profiles;
    this.prizes = prizes;
    this.clock = clock;
    this.json = json.writerFor(ServerMessage.class);
    loop.scheduleAtFixedRate(
        () -> guarded(this::tick), TICK_MILLIS, TICK_MILLIS, TimeUnit.MILLISECONDS);
  }

  @PreDestroy
  void stop() {
    loop.shutdownNow();
  }

  long now() {
    return clock.millis();
  }

  void open(Connection c) {
    run(
        () -> {
          if (connections.size() >= MAX_CONNECTIONS) {
            send(c, new Problem("server_full"));
            c.close(CloseStatus.SERVICE_OVERLOAD);
          } else connections.add(c);
        });
  }

  void close(Connection c) {
    run(
        () -> {
          leave(c);
          connections.remove(c);
          c.end();
        });
  }

  void receive(Connection c, ClientMessage message) {
    // The database is asked in the thread of the sender.
    var profile =
        message instanceof ClientMessage.Car && c.accountId != null
            ? profiles.of(c.accountId)
            : null;
    long now = now();
    run(
        () -> {
          if (!connections.contains(c)) return;
          c.lastHeard = now;
          switch (message) {
            case ClientMessage.State state -> report(c, state, now);
            case ClientMessage.Ping ping -> send(c, new Pong(ping.at(), now));
            case ClientMessage.Hello hello -> hello(c, hello.cityId());
            case ClientMessage.Create m -> create(c, m);
            case ClientMessage.Join m -> join(c, m.code());
            case ClientMessage.Settings m -> change(c, m);
            case ClientMessage.Leave m -> {
              leave(c);
              if (c.cityId != null) sendLobby(c);
            }
            case ClientMessage.Begin m -> begin(c);
            case ClientMessage.Car m -> {
              if (profile == null) return;
              c.carId = profile.currentCar();
              if (c.room != null) sendRoom(c.room);
            }
          }
        });
  }

  /** For a message that makes no sense. */
  void refuse(Connection c) {
    run(() -> send(c, new Problem("invalid_request")));
  }

  private void hello(Connection c, String cityId) {
    try {
      cities.boundsOf(cityId);
    } catch (ApiException e) {
      send(c, new Problem(e.code()));
      return;
    }
    leave(c);
    c.cityId = cityId;
    sendLobby(c);
  }

  private void create(Connection c, ClientMessage.Create m) {
    if (c.cityId == null || c.room != null || !isValid(c.cityId, m.raceId(), m.bots())) {
      send(c, new Problem("invalid_request"));
      return;
    }
    var room = new Room(newCode(), c.cityId);
    room.track = routes.find(c.cityId, m.raceId());
    room.bots = m.bots();
    room.open = m.open();
    rooms.put(room.code, room);
    room.add(c);
    changed(room);
  }

  private void join(Connection c, String code) {
    var room = code == null ? null : rooms.get(code.strip().toUpperCase(Locale.ROOT));
    if (c.cityId == null || c.room != null) send(c, new Problem("invalid_request"));
    else if (room == null || !room.cityId.equals(c.cityId)) {
      send(c, new Problem("room_not_found"));
    } else if (room.run != null) send(c, new Problem("race_running"));
    else if (room.players.size() >= Room.MAX_RACERS) send(c, new Problem("room_full"));
    else {
      room.add(c);
      changed(room);
    }
  }

  private void change(Connection c, ClientMessage.Settings m) {
    if (!isIdleHost(c)) return;
    if (!isValid(c.cityId, m.raceId(), m.bots())) {
      send(c, new Problem("invalid_request"));
      return;
    }
    c.room.track = routes.find(c.cityId, m.raceId());
    c.room.bots = m.bots();
    c.room.open = m.open();
    changed(c.room);
  }

  private boolean isValid(String cityId, String raceId, int bots) {
    return routes.find(cityId, raceId) != null && bots >= 0 && bots < Room.MAX_RACERS;
  }

  private void leave(Connection c) {
    var room = c.room;
    if (room == null) return;
    room.remove(c);
    if (room.players.isEmpty()) {
      // Whoever has finished gets the prize, even when nobody waits for the results.
      if (room.run != null && !room.paying) finish(room);
      rooms.remove(room.code);
      changedCities.add(room.cityId);
    } else changed(room);
  }

  private void begin(Connection c) {
    if (!isIdleHost(c)) return;
    var room = c.room;
    long startsAt = now() + COUNTDOWN;
    var grid = room.startRun(cities.boundsOf(room.cityId), startsAt, random);
    var message =
        new Start(
            room.track.route,
            startsAt,
            WEATHER.get(random.nextInt(WEATHER.size())),
            random.nextInt(24),
            grid.stream()
                .map(r -> new RacerInfo(r.id, r.name, r.carId, r instanceof BotRacer))
                .toList(),
            grid.stream().map(r -> new Place(r.x, r.z, r.heading)).toList());
    changed(room);
    sendAll(room, message);
  }

  private boolean isIdleHost(Connection c) {
    String problem =
        c.room == null
            ? "invalid_request"
            : c.room.host() != c ? "not_host" : c.room.run != null ? "race_running" : null;
    if (problem != null) send(c, new Problem(problem));
    return problem == null;
  }

  private void report(Connection c, ClientMessage.State state, long now) {
    // A last report may arrive after the race has ended.
    if (c.room == null || c.room.run == null || c.racer == null) return;
    if (c.room.run.report(c.racer, state, now)) return;
    // The next reports are already on their way, so one answer has to do for them all.
    if (now - c.lastMoved < 500) return;
    c.lastMoved = now;
    send(c, new Moved(c.racer.x, c.racer.z, c.racer.heading));
  }

  private void tick() {
    long now = now();
    for (var room : List.copyOf(rooms.values())) {
      var run = room.run;
      if (run == null || room.paying || now < run.startsAt) continue;
      run.tick(now);
      sendAll(room, new Positions(run.positions()));
      if (run.over(now)) finish(room);
      else if (run.closing() && !room.closingSent) {
        room.closingSent = true;
        sendAll(room, new Closing(run.closesAt()));
      }
    }
    for (var c : connections) {
      if (now - c.lastHeard > SILENCE) c.close(CloseStatus.SESSION_NOT_RELIABLE);
      else if (c.room == null && c.cityId != null && changedCities.contains(c.cityId)) sendLobby(c);
    }
    changedCities.clear();
  }

  /** Ends the race now. The results follow when the prizes are in the wallets. */
  private void finish(Room room) {
    var run = room.run;
    var order = run.finish();
    room.paying = true;
    for (var p : room.players) p.racer = null;
    Thread.ofVirtual()
        .start(
            () -> {
              var paid = prizes.pay(run.id, order, run.track.route.totalLength());
              run(() -> sendResults(room, run, order, paid));
            });
  }

  private void sendResults(Room room, Run run, List<Racer> order, Map<Integer, Long> paid) {
    var entries = new ArrayList<Result>();
    for (var r : order) {
      Long millis = r.finished() ? r.finishedAt - run.startsAt : null;
      boolean bot = r instanceof BotRacer;
      entries.add(new Result(r.id, r.name, r.carId, bot, millis, paid.getOrDefault(r.id, 0L)));
    }
    room.run = null;
    room.paying = false;
    sendAll(room, new Results(entries));
    if (!room.players.isEmpty()) changed(room);
  }

  /** Tells everybody in the room, and at the next tick those who look at the list of rooms. */
  private void changed(Room room) {
    sendRoom(room);
    changedCities.add(room.cityId);
  }

  private void sendRoom(Room room) {
    for (var c : room.players) {
      send(
          c,
          new RoomState(
              room.code,
              c.id,
              room.host().id,
              room.track.route.id(),
              room.bots,
              room.open,
              room.run != null,
              room.racers()));
    }
  }

  private void sendLobby(Connection c) {
    var races =
        routes
            .of(c.cityId)
            .map(t -> t.route)
            .map(r -> new RaceInfo(r.id(), r.name(), r.laps(), r.totalLength()))
            .toList();
    var open =
        rooms.values().stream()
            .filter(r -> r.open && r.cityId.equals(c.cityId))
            .map(
                r ->
                    new RoomInfo(
                        r.code,
                        r.track.route.id(),
                        r.host().name,
                        r.players.size(),
                        r.run != null))
            .toList();
    send(c, new Lobby(c.cityId, c.name, races, open));
  }

  private String newCode() {
    var code = new StringBuilder();
    do {
      code.setLength(0);
      for (int i = 0; i < CODE_LENGTH; i++) {
        code.append(CODE_LETTERS.charAt(random.nextInt(CODE_LETTERS.length())));
      }
    } while (rooms.containsKey(code.toString()));
    return code.toString();
  }

  private void send(Connection c, ServerMessage message) {
    c.send(new TextMessage(json.writeValueAsString(message)));
  }

  private void sendAll(Room room, ServerMessage message) {
    if (room.players.isEmpty()) return;
    var text = new TextMessage(json.writeValueAsString(message));
    for (var p : room.players) p.send(text);
  }

  private void run(Runnable task) {
    try {
      loop.execute(() -> guarded(task));
    } catch (RejectedExecutionException e) {
      // The server is stopping.
    }
  }

  /** One broken room must not stop the others. */
  private static void guarded(Runnable task) {
    try {
      task.run();
    } catch (RuntimeException e) {
      log.error("Race step failed", e);
    }
  }
}
