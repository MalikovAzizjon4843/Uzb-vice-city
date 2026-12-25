package game.server;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class PlayTest extends ApiTestBase {

  final String play = "/api/plays/" + UUID.randomUUID();

  @BeforeEach
  void startANewThrottleWindow() {
    clock.skip(Duration.ofMinutes(16));
  }

  static Map<String, Object> driven(double metres) {
    return Map.of("cityId", "sandbox", "metres", metres);
  }

  double saved(Browser player) {
    return player.profile().get("progress").get("metres").asDouble();
  }

  @Test
  void aRepeatedOrOlderReportChangesNothing() {
    var player = new Browser().signUp();
    player.send("PUT", play, driven(0));
    clock.skip(Duration.ofMinutes(2));
    for (var metres : new double[] {900, 900, 400}) {
      assertThat(player.send("PUT", play, driven(metres)).status()).isEqualTo(204);
    }
    assertThat(saved(player)).isEqualTo(900);
    player.send("PUT", "/api/plays/" + UUID.randomUUID(), driven(0));
    assertThat(saved(player)).isEqualTo(900);
  }

  @Test
  void cutsOffWhatNoCarCanDrive() {
    var player = new Browser().signUp();
    player.send("PUT", play, driven(1e12));
    assertThat(saved(player)).isZero();
    clock.skip(Duration.ofSeconds(10));
    player.send("PUT", play, driven(1e12));
    assertThat(saved(player)).isCloseTo(700, within(200.0));
  }

  @Test
  void refusesNonsense() {
    var player = new Browser().signUp();
    assertThat(player.send("PUT", play, driven(-1)).code()).isEqualTo("invalid_request");
    assertThat(player.send("PUT", "/api/plays/1", driven(1)).code()).isEqualTo("invalid_request");
    assertThat(player.send("PUT", play, Map.of("cityId", "../x", "metres", 1)).code())
        .isEqualTo("unknown_city");
  }
}
