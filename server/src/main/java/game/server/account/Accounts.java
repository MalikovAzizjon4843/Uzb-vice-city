package game.server.account;

import static java.time.ZoneOffset.UTC;

import game.server.api.ApiException;
import game.server.garage.CarCatalogue;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class Accounts {

  private static final Pattern NICKNAME = Pattern.compile("[A-Za-z0-9_]{3,20}");
  private static final int MIN_PASSWORD = 8;

  /** BCrypt reads no further than this. */
  private static final int MAX_PASSWORD_BYTES = 72;

  private final PasswordEncoder passwords = new BCryptPasswordEncoder();

  /** Checked when the nickname is unknown, so that the answer takes as long as for a real one. */
  private final String nobodysHash = passwords.encode("nobody");

  private final JdbcClient jdbc;
  private final TransactionTemplate transaction;
  private final Clock clock;

  Accounts(JdbcClient jdbc, TransactionTemplate transaction, Clock clock) {
    this.jdbc = jdbc;
    this.transaction = transaction;
    this.clock = clock;
  }

  long create(String nickname, String password) {
    if (nickname == null
        || !NICKNAME.matcher(nickname).matches()
        || password == null
        || password.length() < MIN_PASSWORD
        || password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
      throw ApiException.invalid();
    }
    // Slow on purpose, so it stays outside the transaction.
    var hash = passwords.encode(password);
    try {
      return transaction.execute(
          status -> {
            var now = clock.instant().atOffset(UTC);
            var id =
                jdbc.sql(
                        """
                        insert into accounts (nickname, password_hash, current_car, created_at)
                        values (?, ?, ?, ?) returning id
                        """)
                    .params(nickname, hash, CarCatalogue.STARTER, now)
                    .query(Long.class)
                    .single();
            jdbc.sql("insert into garage_cars (account_id, car_id, acquired_at) values (?, ?, ?)")
                .params(id, CarCatalogue.STARTER, now)
                .update();
            return id;
          });
    } catch (DuplicateKeyException e) {
      throw ApiException.conflict("nickname_taken");
    }
  }

  long check(String nickname, String password) {
    record Row(long id, String passwordHash) {}
    var row =
        jdbc.sql("select id, password_hash from accounts where lower(nickname) = lower(?)")
            .param(nickname == null ? "" : nickname)
            .query(Row.class)
            .optional();
    var given = password == null ? "" : password;
    var fits =
        given.getBytes(StandardCharsets.UTF_8).length <= MAX_PASSWORD_BYTES
            && passwords.matches(given, row.map(Row::passwordHash).orElse(nobodysHash));
    if (row.isEmpty() || !fits) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "bad_credentials");
    }
    return row.get().id();
  }
}
