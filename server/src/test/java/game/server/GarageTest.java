package game.server;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class GarageTest extends ApiTestBase {

  @BeforeEach
  void startANewThrottleWindow() {
    clock.skip(Duration.ofMinutes(16));
  }

  @Test
  void buysACarAndSitsInIt() {
    var player = new Browser().signUp().earn(200_000);
    var profile = player.send("POST", "/api/garage/chumchuq", null).body();
    assertThat(profile.get("balance").asLong()).isEqualTo(80_000);
    assertThat(profile.get("currentCar").asString()).isEqualTo("chumchuq");
    assertThat(profile.get("cars").size()).isEqualTo(2);

    var entries = player.get("/api/wallet").body().get("entries");
    assertThat(entries.size()).isEqualTo(2);
    assertThat(entries.get(0).get("amount").asLong()).isEqualTo(-120_000);
    assertThat(entries.get(0).get("balanceAfter").asLong()).isEqualTo(80_000);
    assertThat(entries.get(0).get("subject").asString()).isEqualTo("chumchuq");
  }

  @Test
  void refusesACarThatIsTooExpensive() {
    var player = new Browser().signUp().earn(119_999);
    var answer = player.send("POST", "/api/garage/chumchuq", null);
    assertThat(answer.code()).isEqualTo("not_enough_money");
    assertThat(player.profile().get("balance").asLong()).isEqualTo(119_999);
    assertThat(player.profile().get("cars").size()).isEqualTo(1);
  }

  @Test
  void refusesUnknownAndOwnedCars() {
    var player = new Browser().signUp().earn(1_000_000);
    assertThat(player.send("POST", "/api/garage/rocket", null).code()).isEqualTo("unknown_car");
    assertThat(player.send("POST", "/api/garage/lochin", null).code())
        .isEqualTo("car_already_owned");
  }

  @Test
  void choosesOnlyOwnCars() {
    var player = new Browser().signUp().earn(120_000);
    player.send("POST", "/api/garage/chumchuq", null);
    var back = player.send("PUT", "/api/garage/current", Map.of("carId", "lochin"));
    assertThat(back.body().get("currentCar").asString()).isEqualTo("lochin");
    assertThat(player.send("PUT", "/api/garage/current", Map.of("carId", "shamol")).code())
        .isEqualTo("car_not_owned");
  }

  @Test
  void manyClicksAtOnceBuyOneCar() throws Exception {
    var player = new Browser().signUp().earn(1_000_000);
    Callable<Integer> click = () -> player.send("POST", "/api/garage/burgut", null).status();
    try (var pool = Executors.newFixedThreadPool(8)) {
      var answers = pool.invokeAll(IntStream.range(0, 16).mapToObj(i -> click).toList());
      var bought = 0;
      for (var answer : answers) if (answer.get() == 200) bought++;
      assertThat(bought).isEqualTo(1);
    }
    assertThat(player.profile().get("balance").asLong()).isEqualTo(650_000);
  }

  @Test
  void theCatalogueStartsWithTheFreeCar() {
    var cars = new Browser().get("/api/cars").body().get("cars");
    assertThat(cars.get(0).get("price").asLong()).isZero();
    assertThat(cars.size()).isGreaterThan(1);
  }
}
