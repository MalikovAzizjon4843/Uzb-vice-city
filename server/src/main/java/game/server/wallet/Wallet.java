package game.server.wallet;

import static java.time.ZoneOffset.UTC;

import game.server.api.ApiException;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** The only code that changes a balance. Every change leaves an entry. */
@Service
public class Wallet {

  public static final String CAR = "car";
  public static final String TAXI = "taxi";
  public static final String RACE = "race";

  private static final int RECENT = 50;

  public record Entry(
      long id, long amount, long balanceAfter, String kind, String subject, Instant createdAt) {}

  private final JdbcClient jdbc;
  private final Clock clock;

  Wallet(JdbcClient jdbc, Clock clock) {
    this.jdbc = jdbc;
    this.clock = clock;
  }

  /**
   * Makes the other money operations of this account wait until the transaction ends. Call it before
   * reading anything that the decision depends on.
   */
  @Transactional(propagation = Propagation.MANDATORY)
  public void lock(long accountId) {
    jdbc.sql("select id from accounts where id = ? for update")
        .param(accountId)
        .query(Long.class)
        .single();
  }

  /**
   * Adds a positive or takes a negative amount.
   *
   * @param subject what it is for. The database refuses to pay for the same thing twice.
   */
  @Transactional(propagation = Propagation.MANDATORY)
  public void change(long accountId, long amount, String kind, String subject) {
    var balance =
        jdbc.sql(
                """
                update accounts set balance = balance + :amount
                where id = :id and balance + :amount >= 0 returning balance
                """)
            .param("amount", amount)
            .param("id", accountId)
            .query(Long.class)
            .optional()
            .orElseThrow(() -> ApiException.conflict("not_enough_money"));
    jdbc.sql(
            """
            insert into wallet_entries
              (account_id, amount, balance_after, kind, subject, created_at)
            values (?, ?, ?, ?, ?, ?)
            """)
        .params(accountId, amount, balance, kind, subject, clock.instant().atOffset(UTC))
        .update();
  }

  /** Newest first. */
  List<Entry> recent(long accountId) {
    return jdbc.sql(
            """
            select id, amount, balance_after, kind, subject, created_at from wallet_entries
            where account_id = ? order by id desc limit ?
            """)
        .params(accountId, RECENT)
        .query(
            (row, n) ->
                new Entry(
                    row.getLong("id"),
                    row.getLong("amount"),
                    row.getLong("balance_after"),
                    row.getString("kind"),
                    row.getString("subject"),
                    row.getTimestamp("created_at").toInstant()))
        .list();
  }
}
