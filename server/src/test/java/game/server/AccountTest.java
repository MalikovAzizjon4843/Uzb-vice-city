package game.server;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class AccountTest extends ApiTestBase {

  @BeforeEach
  void startANewThrottleWindow() {
    clock.skip(Duration.ofMinutes(16));
  }

  @Test
  void signsUpWithTheStarterCarAndNoMoney() {
    var player = new Browser().signUp();
    var profile = player.profile();
    assertThat(profile.get("nickname").asString()).isEqualTo(player.nickname);
    assertThat(profile.get("balance").asLong()).isZero();
    assertThat(profile.get("cars").toString()).isEqualTo("[\"lochin\"]");
    assertThat(profile.get("currentCar").asString()).isEqualTo("lochin");
  }

  @Test
  void aGuestHasNoProfile() {
    assertThat(new Browser().profile().isNull()).isTrue();
    assertThat(new Browser().get("/api/wallet").code()).isEqualTo("not_signed_in");
  }

  @Test
  void signsInFromAnotherBrowserInAnyCase() {
    var first = new Browser().signUp();
    var second = new Browser();
    var login = Map.of("nickname", first.nickname.toUpperCase(), "password", PASSWORD);
    assertThat(second.send("POST", "/api/session", login).status()).isEqualTo(200);
    assertThat(second.profile().get("nickname").asString()).isEqualTo(first.nickname);
  }

  @Test
  void signingOutEndsOnlyThisSession() {
    var first = new Browser().signUp();
    var second = new Browser();
    second.send("POST", "/api/session", Map.of("nickname", first.nickname, "password", PASSWORD));
    assertThat(first.send("DELETE", "/api/session", null).status()).isEqualTo(204);
    assertThat(first.profile().isNull()).isTrue();
    assertThat(second.profile().isNull()).isFalse();
  }

  @Test
  void aSessionExpires() {
    var player = new Browser().signUp();
    clock.skip(Duration.ofDays(61));
    // The browser drops the cookie by real time, so this one is refused by the server.
    assertThat(player.profile().isNull()).isTrue();
  }

  @Test
  void theCookieIsOutOfReachOfScripts() {
    var answer =
        new Browser()
            .send(
                "POST",
                "/api/account",
                Map.of("nickname", new Browser().nickname, "password", PASSWORD));
    assertThat(answer.setCookie()).contains("HttpOnly", "SameSite=Strict", "Path=/api");
    var stored =
        jdbc.sql("select count(*) from sessions where token_hash = convert_to(?, 'UTF8')")
            .param(answer.setCookie().split("[=;]")[1])
            .query(Integer.class)
            .single();
    assertThat(stored).isZero();
  }

  @Test
  void refusesATakenNickname() {
    var first = new Browser().signUp();
    var answer =
        new Browser()
            .send(
                "POST",
                "/api/account",
                Map.of("nickname", first.nickname.toUpperCase(), "password", PASSWORD));
    assertThat(answer.status()).isEqualTo(409);
    assertThat(answer.code()).isEqualTo("nickname_taken");
  }

  @ParameterizedTest
  @CsvSource({"ab,long enough", "has space,long enough", "fine_name,short", "'<b>x</b>',long enough"})
  void refusesBadNamesAndPasswords(String nickname, String password) {
    var answer =
        new Browser()
            .send("POST", "/api/account", Map.of("nickname", nickname, "password", password));
    assertThat(answer.status()).isEqualTo(400);
    assertThat(answer.code()).isEqualTo("invalid_request");
  }

  @Test
  void refusesAPasswordThatBcryptWouldCut() {
    var answer =
        new Browser()
            .send("POST", "/api/account", Map.of("nickname", "fine_name", "password", "ў".repeat(37)));
    assertThat(answer.code()).isEqualTo("invalid_request");
  }

  @ParameterizedTest
  @ValueSource(strings = {"", "{", "[]", "null", "{}"})
  void refusesMalformedBodies(String body) {
    assertThat(new Browser().raw("POST", "/api/account", body, true).status()).isEqualTo(400);
  }

  @Test
  void stopsPasswordGuessingButNotThePlayer() {
    var player = new Browser().signUp();
    var thief = new Browser();
    var guess = Map.of("nickname", player.nickname, "password", "wrong guess");
    for (int i = 0; i < 10; i++) {
      assertThat(thief.send("POST", "/api/session", guess).code()).isEqualTo("bad_credentials");
    }
    assertThat(thief.send("POST", "/api/session", guess).code()).isEqualTo("too_many_attempts");
    assertThat(player.profile().isNull()).isFalse();
    clock.skip(Duration.ofMinutes(16));
    var right = Map.of("nickname", player.nickname, "password", PASSWORD);
    assertThat(thief.send("POST", "/api/session", right).status()).isEqualTo(200);
  }

  @Test
  void refusesRequestsFromOtherSites() {
    var player = new Browser().signUp();
    var answer = player.raw("DELETE", "/api/session", null, false);
    assertThat(answer.status()).isEqualTo(403);
    assertThat(player.profile().isNull()).isFalse();
  }
}
