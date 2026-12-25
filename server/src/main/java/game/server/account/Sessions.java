package game.server.account;

import static java.time.ZoneOffset.UTC;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Random tokens that stand for a signed-in player. Other transports can use {@link #find} too. */
@Service
public class Sessions {

  static final Duration LIFETIME = Duration.ofDays(60);

  private final SecureRandom random = new SecureRandom();
  private final JdbcClient jdbc;
  private final Clock clock;

  Sessions(JdbcClient jdbc, Clock clock) {
    this.jdbc = jdbc;
    this.clock = clock;
  }

  String open(long accountId) {
    var now = clock.instant().atOffset(UTC);
    jdbc.sql("delete from sessions where expires_at < ?").param(now).update();
    var bytes = new byte[32];
    random.nextBytes(bytes);
    var token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    jdbc.sql("insert into sessions (token_hash, account_id, expires_at) values (?, ?, ?)")
        .params(hash(token), accountId, now.plus(LIFETIME))
        .update();
    return token;
  }

  /** The account of a token, or empty when it is missing, unknown or expired. */
  public Optional<Long> find(String token) {
    if (token == null) return Optional.empty();
    return jdbc.sql("select account_id from sessions where token_hash = ? and expires_at > ?")
        .params(hash(token), clock.instant().atOffset(UTC))
        .query(Long.class)
        .optional();
  }

  void close(String token) {
    if (token != null) {
      jdbc.sql("delete from sessions where token_hash = ?").param(hash(token)).update();
    }
  }

  private static byte[] hash(String token) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
