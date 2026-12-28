package game.server;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.networknt.schema.InputFormat;
import com.networknt.schema.Schema;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SpecificationVersion;
import java.net.URI;
import java.net.http.WebSocket;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/** Races over real WebSockets. Every message of the server is checked against the contract. */
class RaceTest extends ApiTestBase {

  private static final Schema SERVER_MESSAGE = messageSchema();

  @BeforeEach
  void startANewThrottleWindow() {
    clock.skip(Duration.ofMinutes(16));
  }

  /** One page of the game. */
  private final class Page implements WebSocket.Listener {
    private final LinkedBlockingQueue<String> received = new LinkedBlockingQueue<>();
    private final StringBuilder part = new StringBuilder();
    private final CompletableFuture<Integer> closed = new CompletableFuture<>();
    private final WebSocket socket;

    Page(Browser browser) {
      this(browser, "http://localhost:" + port);
    }

    Page(Browser browser, String origin) {
      socket =
          browser
              .http
              .newWebSocketBuilder()
              .header("Origin", origin)
              .buildAsync(URI.create("ws://localhost:" + port + "/api/race"), this)
              .join();
    }

    @Override
    public CompletionStage<?> onText(WebSocket ws, CharSequence data, boolean last) {
      part.append(data);
      if (last) {
        received.add(part.toString());
        part.setLength(0);
      }
      ws.request(1);
      return null;
    }

    @Override
    public CompletionStage<?> onClose(WebSocket ws, int code, String reason) {
      closed.complete(code);
      return null;
    }

    void say(Map<String, Object> message) {
      socket.sendText(JSON.writeValueAsString(message), true).join();
    }

    /** The next message of a type. Others before it are only checked. */
    JsonNode hear(String type) {
      while (true) {
        String text;
        try {
          text = received.poll(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
          throw new IllegalStateException(e);
        }
        assertThat(text).as("waiting for " + type).isNotNull();
        assertThat(SERVER_MESSAGE.validate(text, InputFormat.JSON)).as(text).isEmpty();
        var message = JSON.readTree(text);
        if (message.get("type").asString().equals(type)) return message;
      }
    }

    /** Rooms of other tests may still close, and each of them brings a new list. */
    void hearOfRoom(String code) {
      while (!hear("lobby").get("rooms").toString().contains(code)) {}
    }

    Page enter() {
      say(Map.of("type", "hello", "cityId", "sandbox"));
      hear("lobby");
      return this;
    }

    JsonNode create(int bots) {
      say(Map.of("type", "create", "raceId", raceId(), "bots", bots, "open", true));
      return hear("room");
    }

    JsonNode join(String code) {
      say(Map.of("type", "join", "code", code));
      return hear("room");
    }

    String problem() {
      return hear("problem").get("code").asString();
    }

    void report(double x, double z) {
      // The server ignores what is not newer than the last report.
      say(
          Map.of(
              "type", "state", "at", clock.millis(), "x", x, "z", z, "heading", 0, "speed", 25,
              "steer", 0));
      say(Map.of("type", "ping", "at", 1));
      hear("pong");
      try {
        // The server closes pages that send more than 60 messages a second.
        Thread.sleep(36);
      } catch (InterruptedException e) {
        throw new IllegalStateException(e);
      }
    }

    /** Follows the line from the grid to the finish, 25 m each second. The others only stay connected. */
    void drive(JsonNode route, Page... others) {
      var line = route.get("line");
      int points = line.size() / 3;
      double step = route.get("length").asDouble() / points;
      int stride = (int) (25 / step);
      int all = points * route.get("laps").asInt();
      for (int i = -4; i <= all + stride; i += stride) {
        clock.skip(Duration.ofSeconds(1));
        int at = Math.floorMod(i, points) * 3;
        for (var other : others) other.say(Map.of("type", "ping", "at", 1));
        report(line.get(at).asDouble(), line.get(at + 1).asDouble());
      }
    }
  }

  private static String raceId() {
    return "halqa";
  }

  @Test
  void aSignedInPlayerWinsMoneyFromBots() {
    var browser = new Browser().signUp();
    var page = new Page(browser).enter();
    var room = page.create(3);
    assertThat(room.get("racers").get(0).get("name").asString()).isEqualTo(browser.nickname);

    page.say(Map.of("type", "begin"));
    var start = page.hear("start");
    assertThat(start.get("racers").size()).isEqualTo(4);
    assertThat(start.get("grid").size()).isEqualTo(4);
    clock.skip(Duration.ofSeconds(9));
    page.drive(start.get("route"));

    var results = page.hear("results").get("entries");
    assertThat(results.size()).isEqualTo(4);
    long prize = 0;
    int behind = 0;
    for (int i = 0; i < 4; i++) {
      assertThat(results.get(i).get("millis").isNull()).isFalse();
      if (results.get(i).get("bot").asBoolean()) continue;
      prize = results.get(i).get("prize").asLong();
      behind = 3 - i;
    }
    assertThat(prize)
        .isEqualTo(Math.round(behind * 1500 * lengthOf(start.get("route")) / 3000 / 100) * 100);
    assertThat(prize).isPositive();
    assertThat(browser.profile().get("balance").asLong()).isEqualTo(prize);
    var entry = browser.get("/api/wallet").body().get("entries").get(0);
    assertThat(entry.get("kind").asString()).isEqualTo("race");
    assertThat(page.hear("room").get("running").asBoolean()).isFalse();
  }

  private static double lengthOf(JsonNode route) {
    return route.get("length").asDouble() * route.get("laps").asInt();
  }

  @Test
  void playersSeeEachOtherAndTheRoomClosesAfterTheWinner() {
    var host = new Page(new Browser().signUp()).enter();
    var guest = new Page(new Browser()).enter();
    var code = host.create(0).get("code").asString();
    guest.hearOfRoom(code);
    int guestId = guest.join(code.toLowerCase()).get("you").asInt();
    assertThat(host.hear("room").get("racers").size()).isEqualTo(2);

    guest.say(Map.of("type", "begin"));
    assertThat(guest.problem()).isEqualTo("not_host");
    host.say(Map.of("type", "begin"));
    var start = host.hear("start");
    clock.skip(Duration.ofSeconds(10));
    var place = start.get("grid").get(gridOf(start, guestId));
    guest.report(place.get("x").asDouble(), place.get("z").asDouble());
    host.drive(start.get("route"), guest);
    guest.hear("closing");
    clock.skip(Duration.ofSeconds(61));
    var results = guest.hear("results").get("entries");
    assertThat(results.get(0).get("id").asInt()).isNotEqualTo(guestId);
    assertThat(results.get(0).get("prize").asLong()).isPositive();
    assertThat(results.get(1).get("millis").isNull()).isTrue();
    assertThat(results.get(1).get("prize").asLong()).isZero();
  }

  private static int gridOf(JsonNode start, int id) {
    for (int i = 0; ; i++) if (start.get("racers").get(i).get("id").asInt() == id) return i;
  }

  @Test
  void aJumpIsSentBack() {
    var page = new Page(new Browser()).enter();
    page.create(0);
    page.say(Map.of("type", "begin"));
    var grid = page.hear("start").get("grid").get(0);
    clock.skip(Duration.ofSeconds(10));
    page.say(
        Map.of(
            "type", "state", "at", clock.millis(), "x", grid.get("x").asDouble() + 400, "z",
            grid.get("z").asDouble(), "heading", 0, "speed", 0, "steer", 0));
    var moved = page.hear("moved");
    assertThat(moved.get("x").asDouble()).isEqualTo(grid.get("x").asDouble());
  }

  @Test
  void theNextPlayerBecomesHostAndTheEmptyRoomDisappears() {
    var first = new Page(new Browser()).enter();
    var second = new Page(new Browser()).enter();
    var code = first.create(2).get("code").asString();
    int id = second.join(code).get("you").asInt();
    first.say(Map.of("type", "leave"));
    assertThat(second.hear("room").get("host").asInt()).isEqualTo(id);
    second.say(Map.of("type", "leave"));
    second.hear("lobby");
    second.say(Map.of("type", "join", "code", code));
    assertThat(second.problem()).isEqualTo("room_not_found");
  }

  private static Map<String, Object> resume(JsonNode room) {
    return Map.of(
        "type", "resume", "cityId", "sandbox", "code", room.get("code").asString(), "seat",
        room.get("seat").asString());
  }

  private JsonNode comeBack(Page page, JsonNode room) {
    page.say(resume(room));
    return page.hear("room");
  }

  @Test
  void theHostFindsTheRoomAgainWithinThreeMinutes() {
    var browser = new Browser();
    var host = new Page(browser).enter();
    var room = host.create(2);
    var code = room.get("code").asString();
    host.socket.abort();
    clock.skip(Duration.ofSeconds(100));

    // Meanwhile a friend follows the link.
    var friend = new Page(new Browser()).enter();
    var seen = friend.join(code);
    assertThat(seen.get("host").asInt()).isEqualTo(room.get("you").asInt());
    assertThat(seen.get("away").toString()).isEqualTo("[" + room.get("you").asInt() + "]");
    clock.skip(Duration.ofSeconds(75));

    var again = new Page(browser);
    var back = comeBack(again, room);
    assertThat(back.get("you").asInt()).isEqualTo(room.get("you").asInt());
    assertThat(back.get("host").asInt()).isEqualTo(room.get("you").asInt());
    assertThat(back.get("away").size()).isZero();
    assertThat(back.get("racers").size()).isEqualTo(2);
    again.say(Map.of("type", "begin"));
    assertThat(friend.hear("start").get("racers").size()).isEqualTo(4);
  }

  @Test
  void theSeatIsGivenUpAfterThreeMinutes() {
    var browser = new Browser();
    var host = new Page(browser).enter();
    var room = host.create(0);
    var friend = new Page(new Browser()).enter();
    int id = friend.join(room.get("code").asString()).get("you").asInt();
    host.socket.abort();
    while (friend.hear("room").get("away").isEmpty()) {}
    clock.skip(Duration.ofSeconds(181));
    assertThat(friend.hear("room").get("host").asInt()).isEqualTo(id);

    var late = new Page(browser);
    late.say(resume(room));
    assertThat(late.problem()).isEqualTo("seat_lost");
    late.hear("lobby");
  }

  @Test
  void aSeatNeedsItsSecretAndItsAccount() {
    var room = new Page(new Browser().signUp()).enter().create(0);
    var thief = new Page(new Browser());
    thief.say(resume(room));
    assertThat(thief.problem()).isEqualTo("seat_lost");
    thief.say(
        Map.of(
            "type", "resume", "cityId", "sandbox", "code", room.get("code").asString(), "seat", ""));
    assertThat(thief.problem()).isEqualTo("seat_lost");
  }

  @Test
  void aRacerWhoComesBackWithinThirtySecondsGoesOn() {
    var browser = new Browser();
    var page = new Page(browser).enter();
    var room = page.create(1);
    page.say(Map.of("type", "begin"));
    var start = page.hear("start");
    clock.skip(Duration.ofSeconds(10));
    var place = start.get("grid").get(gridOf(start, room.get("you").asInt()));
    double x = place.get("x").asDouble() + 3;
    double z = place.get("z").asDouble() + 3;
    page.report(x, z);
    page.socket.abort();
    clock.skip(Duration.ofSeconds(25));

    var again = new Page(browser);
    assertThat(comeBack(again, room).get("racing").asBoolean()).isTrue();
    var goesOn = again.hear("start");
    assertThat(goesOn.get("startsAt").asLong()).isEqualTo(start.get("startsAt").asLong());
    var here = goesOn.get("grid").get(gridOf(goesOn, room.get("you").asInt()));
    assertThat(here.get("x").asDouble()).isEqualTo(x);
    assertThat(here.get("z").asDouble()).isEqualTo(z);
    assertThat(again.hear("positions").get("cars").size()).isEqualTo(2);
  }

  @Test
  void aRacerWhoStaysAwayLosesTheRaceButNotTheRoom() {
    var browser = new Browser();
    var page = new Page(browser).enter();
    var room = page.create(0);
    var friend = new Page(new Browser()).enter();
    friend.join(room.get("code").asString());
    page.say(Map.of("type", "begin"));
    friend.hear("start");
    page.socket.abort();
    for (int i = 0; i < 32; i++) {
      clock.skip(Duration.ofSeconds(1));
      friend.say(Map.of("type", "ping", "at", 1));
      friend.hear("pong");
    }
    while (friend.hear("positions").get("cars").size() != 1) {}

    var again = new Page(browser);
    var back = comeBack(again, room);
    assertThat(back.get("running").asBoolean()).isTrue();
    assertThat(back.get("racing").asBoolean()).isFalse();
    friend.say(Map.of("type", "leave"));
    again.hear("results");
  }

  @Test
  void aNewPageTakesTheSeatFromAConnectionThatOnlySeemsOpen() {
    var browser = new Browser();
    var old = new Page(browser).enter();
    var room = old.create(0);
    var back = comeBack(new Page(browser), room);
    assertThat(back.get("racers").size()).isEqualTo(1);
    assertThat(old.closed.orTimeout(5, TimeUnit.SECONDS).join()).isEqualTo(4001);
  }

  @Test
  void aRoomTakesTenPlayers() {
    var code = new Page(new Browser()).enter().create(9).get("code").asString();
    for (int i = 0; i < 9; i++) new Page(new Browser()).enter().join(code);
    var late = new Page(new Browser()).enter();
    late.say(Map.of("type", "join", "code", code));
    assertThat(late.problem()).isEqualTo("room_full");
  }

  @Test
  void refusesNonsenseAndGoesOn() {
    var page = new Page(new Browser()).enter();
    for (var text : new String[] {"", "null", "[]", "{", "{\"type\":\"x\"}", "{\"type\":\"ping\"}"}) {
      page.socket.sendText(text, true).join();
      assertThat(page.problem()).as(text).isEqualTo("invalid_request");
    }
    page.say(Map.of("type", "create", "raceId", "../x", "bots", 3, "open", true));
    assertThat(page.problem()).isEqualTo("invalid_request");
    page.say(Map.of("type", "create", "raceId", raceId(), "bots", 10, "open", true));
    assertThat(page.problem()).isEqualTo("invalid_request");
    page.create(1);
  }

  @Test
  void refusesPagesOfOtherSites() {
    assertThatThrownBy(() -> new Page(new Browser(), "https://example.com"))
        .isInstanceOf(CompletionException.class);
  }

  private static Schema messageSchema() {
    var schema = JSON.createObjectNode();
    schema.set("components", CONTRACT.get("components"));
    schema.put("$ref", "#/components/schemas/RaceServerMessage");
    return SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_2020_12)
        .getSchema(schema.toString(), InputFormat.JSON);
  }
}
