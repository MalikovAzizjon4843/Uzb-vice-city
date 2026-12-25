package game.server.account;

import game.server.api.ApiException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Limits password guessing and mass sign-up from one address. Kept in memory, so it is per server
 * and forgets everything on a restart.
 */
@Component
class LoginThrottle {

  private static final Duration WINDOW = Duration.ofMinutes(15);
  private static final int MAX_KEYS = 100_000;

  private record Count(int used, Instant since) {}

  private final Map<String, Count> counts = new HashMap<>();
  private final Clock clock;

  LoginThrottle(Clock clock) {
    this.clock = clock;
  }

  /** Counts one attempt and refuses it when the key has used up its limit for this window. */
  synchronized void use(String key, int limit) {
    var now = clock.instant();
    if (counts.size() >= MAX_KEYS) counts.values().removeIf(c -> isOver(c, now));
    var count = counts.get(key);
    if (count == null || isOver(count, now)) count = new Count(0, now);
    if (count.used >= limit) {
      throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "too_many_attempts");
    }
    counts.put(key, new Count(count.used + 1, count.since));
  }

  synchronized void forget(String key) {
    counts.remove(key);
  }

  private static boolean isOver(Count count, Instant now) {
    return count.since.plus(WINDOW).isBefore(now);
  }
}
