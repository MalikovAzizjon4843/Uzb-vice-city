package game.server;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class TaxiTest extends ApiTestBase {

  final String ride = ride();

  @BeforeEach
  void startANewThrottleWindow() {
    clock.skip(Duration.ofMinutes(16));
  }

  static String ride() {
    return "/api/taxi/rides/" + UUID.randomUUID().toString().replace("-", "");
  }

  /** 800 m in a straight line, 1200 m by road. */
  static Map<String, Object> order() {
    return new HashMap<>(
        Map.of(
            "cityId", "sandbox",
            "pickup", Map.of("x", -400, "z", 0),
            "dropoff", Map.of("x", 400, "z", 0),
            "distance", 1200,
            "expectedSeconds", 170,
            "rate", 100));
  }

  static Map<String, Object> conduct(boolean completed, int hits) {
    return Map.of(
        "completed", completed, "seconds", 100, "hits", hits, "harshSeconds", 0, "speedingSeconds", 0);
  }

  @Test
  void paysForARide() {
    var player = new Browser().signUp();
    assertThat(player.send("PUT", ride, order()).status()).isEqualTo(204);
    clock.skip(Duration.ofSeconds(100));
    var answer = player.send("POST", ride + "/finish", conduct(true, 0)).body();
    // 6000 + 1.2 km x 3000 + 170 s at 500 per minute = 11 016, down to a step of 500.
    assertThat(answer.get("receipt").toString()).isEqualTo("{\"stars\":5,\"fare\":11000,\"tip\":1600}");
    var profile = answer.get("profile");
    assertThat(profile.get("balance").asLong()).isEqualTo(12_600);
    assertThat(profile.get("progress").get("rides").asInt()).isEqualTo(1);
    assertThat(profile.get("progress").get("rating").asDouble()).isEqualTo(5);
    var entry = player.get("/api/wallet").body().get("entries").get(0);
    assertThat(entry.get("kind").asString()).isEqualTo("taxi");
    assertThat(entry.get("amount").asLong()).isEqualTo(12_600);
  }

  @Test
  void repeatedRequestsPayOnce() throws Exception {
    var player = new Browser().signUp();
    player.send("PUT", ride, order());
    clock.skip(Duration.ofSeconds(100));
    assertThat(player.send("PUT", ride, order()).status()).isEqualTo(204);
    Callable<Answer> finish = () -> player.send("POST", ride + "/finish", conduct(true, 0));
    try (var pool = Executors.newFixedThreadPool(8)) {
      for (var answer : pool.invokeAll(IntStream.range(0, 16).mapToObj(i -> finish).toList())) {
        assertThat(answer.get().body().get("receipt").get("fare").asLong()).isEqualTo(11_000);
      }
    }
    // Starting it again does not open it again.
    player.send("PUT", ride, order());
    clock.skip(Duration.ofSeconds(100));
    finish.call();
    assertThat(player.profile().get("balance").asLong()).isEqualTo(12_600);
  }

  @Test
  void anAbandonedRidePaysNothingAndCostsRating() {
    var player = new Browser().signUp();
    player.send("PUT", ride, order());
    var answer = player.send("POST", ride + "/finish", conduct(false, 0)).body();
    assertThat(answer.get("receipt").toString()).isEqualTo("{\"stars\":1,\"fare\":0,\"tip\":0}");
    var progress = answer.get("profile").get("progress");
    assertThat(progress.get("rides").asInt()).isZero();
    assertThat(progress.get("rating").asDouble()).isEqualTo(1);
    assertThat(player.get("/api/wallet").body().get("entries").size()).isZero();
  }

  @Test
  void refusesARideThatIsFasterThanACar() {
    var player = new Browser().signUp();
    player.send("PUT", ride, order());
    clock.skip(Duration.ofSeconds(10));
    assertThat(player.send("POST", ride + "/finish", conduct(true, 0)).code())
        .isEqualTo("impossible_ride");
    assertThat(player.profile().get("balance").asLong()).isZero();
  }

  @ParameterizedTest
  @CsvSource({
    "distance,700", "distance,99999", "distance,0", "expectedSeconds,30", "expectedSeconds,5000",
    "rate,900", "rate,-100"
  })
  void refusesImpossibleOrders(String field, int value) {
    var order = order();
    order.put(field, value);
    assertThat(new Browser().signUp().raw("PUT", ride, JSON.writeValueAsString(order), true).code())
        .isEqualTo("impossible_ride");
  }

  @Test
  void refusesStopsOutsideTheCityOrTooClose() {
    var player = new Browser().signUp();
    var far = order();
    far.put("dropoff", Map.of("x", 1e9, "z", 0));
    assertThat(player.send("PUT", ride, far).code()).isEqualTo("impossible_ride");
    var near = order();
    near.put("dropoff", near.get("pickup"));
    assertThat(player.send("PUT", ride, near).code()).isEqualTo("impossible_ride");
    var nowhere = order();
    nowhere.remove("dropoff");
    assertThat(player.send("PUT", ride, nowhere).code()).isEqualTo("invalid_request");
    assertThat(player.send("PUT", "/api/taxi/rides/x", order()).code()).isEqualTo("invalid_request");
  }

  @Test
  void aPlayerHasOnePassengerAtATimeAndOnlyTheirOwn() {
    var player = new Browser().signUp();
    var next = ride();
    player.send("PUT", ride, order());
    player.send("PUT", next, order());
    clock.skip(Duration.ofSeconds(100));
    assertThat(player.send("POST", ride + "/finish", conduct(true, 0)).code())
        .isEqualTo("unknown_ride");
    assertThat(new Browser().signUp().send("POST", next + "/finish", conduct(true, 0)).code())
        .isEqualTo("unknown_ride");
    assertThat(player.send("POST", next + "/finish", conduct(true, 1)).body().get("receipt").get("stars").asInt())
        .isEqualTo(4);
  }

  @Test
  void refusesNegativeNumbersAndGuests() {
    var player = new Browser().signUp();
    player.send("PUT", ride, order());
    clock.skip(Duration.ofSeconds(100));
    assertThat(player.send("POST", ride + "/finish", conduct(true, -5)).code())
        .isEqualTo("invalid_request");
    assertThat(new Browser().send("PUT", ride, order()).code()).isEqualTo("not_signed_in");
  }
}
