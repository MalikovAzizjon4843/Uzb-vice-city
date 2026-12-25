package game.server.account;

import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Everything the menu shows about a player, read in one go. */
@Service
public class Profiles {

  public record Profile(
      String nickname, long balance, String currentCar, List<String> cars, Progress progress) {}

  /** {@code rating} is the average of the last 50 rides, null before the first one. */
  public record Progress(double metres, int rides, Double rating) {}

  private final JdbcClient jdbc;

  Profiles(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public Profile of(long accountId) {
    var cars =
        jdbc.sql("select car_id from garage_cars where account_id = ? order by acquired_at, car_id")
            .param(accountId)
            .query(String.class)
            .list();
    var progress =
        jdbc.sql(
                """
                select
                  (select coalesce(sum(metres), 0) from plays where account_id = :id) as metres,
                  (select count(*) from taxi_rides where account_id = :id and completed) as rides,
                  (select avg(stars)::double precision from (
                    select stars from taxi_rides where account_id = :id and finished_at is not null
                    order by finished_at desc limit 50) latest) as rating
                """)
            .param("id", accountId)
            .query(Progress.class)
            .single();
    return jdbc.sql("select nickname, balance, current_car from accounts where id = ?")
        .param(accountId)
        .query(
            (row, n) ->
                new Profile(
                    row.getString("nickname"),
                    row.getLong("balance"),
                    row.getString("current_car"),
                    cars,
                    progress))
        .single();
  }
}
