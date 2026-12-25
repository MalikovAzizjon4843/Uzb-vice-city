package game.server.progress;

import static java.time.ZoneOffset.UTC;

import game.server.account.SignedIn;
import game.server.api.ApiException;
import java.time.Clock;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Distance driven. No money depends on it, so the client is believed within what a car can do. */
@RestController
class PlayController {

  record Play(String cityId, double metres) {}

  private final JdbcClient jdbc;
  private final Cities cities;
  private final Clock clock;

  PlayController(JdbcClient jdbc, Cities cities, Clock clock) {
    this.jdbc = jdbc;
    this.cities = cities;
    this.clock = clock;
  }

  @PutMapping("/api/plays/{playId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void save(SignedIn player, @PathVariable UUID playId, @RequestBody Play play) {
    cities.boundsOf(play.cityId());
    if (!(play.metres() >= 0)) throw ApiException.invalid();
    // The first report starts the clock. Later ones only grow, by at most the top speed.
    jdbc.sql(
            """
            insert into plays (account_id, play_id, city_id, started_at, updated_at)
            values (:account, :play, :city, :now, :now)
            on conflict (account_id, play_id) do update set
              metres = greatest(plays.metres, least(
                :metres, extract(epoch from :now - plays.started_at)::double precision * :speed)),
              updated_at = :now
            """)
        .param("account", player.accountId())
        .param("play", playId)
        .param("city", play.cityId())
        .param("now", clock.instant().atOffset(UTC))
        .param("metres", play.metres())
        .param("speed", Limits.TOP_SPEED)
        .update();
  }
}
