package game.server.taxi;

import static java.time.ZoneOffset.UTC;

import game.server.account.Profiles;
import game.server.account.Profiles.Profile;
import game.server.account.SignedIn;
import game.server.api.ApiException;
import game.server.progress.Cities;
import game.server.taxi.Fares.Conduct;
import game.server.taxi.Fares.Order;
import game.server.taxi.Fares.Receipt;
import game.server.wallet.Wallet;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Rides of signed-in players. The server takes the time, sets the price and pays. */
@RestController
class TaxiController {

  private static final Pattern RIDE_ID = Pattern.compile("[0-9a-f]{32}");
  private static final int MOST = 1_000_000;

  record Stop(double x, double z) {}

  record Start(
      String cityId, Stop pickup, Stop dropoff, int distance, int expectedSeconds, int rate) {}

  record Report(
      boolean completed, int seconds, int hits, int harshSeconds, int speedingSeconds) {}

  record Settled(Receipt receipt, Profile profile) {}

  private record Ride(
      double straight, int distance, int expectedSeconds, int rate, Instant startedAt, Receipt receipt) {}

  private final JdbcClient jdbc;
  private final Cities cities;
  private final Wallet wallet;
  private final Profiles profiles;
  private final Clock clock;

  TaxiController(
      JdbcClient jdbc, Cities cities, Wallet wallet, Profiles profiles, Clock clock) {
    this.jdbc = jdbc;
    this.cities = cities;
    this.wallet = wallet;
    this.profiles = profiles;
    this.clock = clock;
  }

  /** The passenger got in. An earlier ride that never ended is forgotten. */
  @PutMapping("/api/taxi/rides/{rideId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  @Transactional
  public void begin(SignedIn player, @PathVariable String rideId, @RequestBody Start start) {
    if (!RIDE_ID.matcher(rideId).matches() || start.pickup() == null || start.dropoff() == null) {
      throw ApiException.invalid();
    }
    var bounds = cities.boundsOf(start.cityId());
    var from = start.pickup();
    var to = start.dropoff();
    var straight = Math.hypot(from.x() - to.x(), from.z() - to.z());
    if (!bounds.contains(from.x(), from.z())
        || !bounds.contains(to.x(), to.z())
        || !Plausibility.isPossibleOrder(
            straight, start.distance(), start.expectedSeconds(), start.rate())) {
      throw ApiException.conflict("impossible_ride");
    }
    var id = player.accountId();
    wallet.lock(id);
    jdbc.sql(
            "delete from taxi_rides where account_id = ? and ride_id <> ? and finished_at is null")
        .params(id, rideId)
        .update();
    jdbc.sql(
            """
            insert into taxi_rides
              (account_id, ride_id, city_id, straight, distance, expected_seconds, rate, started_at)
            values (?, ?, ?, ?, ?, ?, ?, ?) on conflict (account_id, ride_id) do nothing
            """)
        .params(
            id,
            rideId,
            start.cityId(),
            straight,
            start.distance(),
            start.expectedSeconds(),
            start.rate(),
            clock.instant().atOffset(UTC))
        .update();
  }

  /** Ends the ride and pays for it. A repeated request gets the same receipt and no more money. */
  @PostMapping("/api/taxi/rides/{rideId}/finish")
  @Transactional
  public Settled finish(
      SignedIn player, @PathVariable String rideId, @RequestBody Report report) {
    if (!isCount(report.seconds())
        || !isCount(report.hits())
        || !isCount(report.harshSeconds())
        || !isCount(report.speedingSeconds())) {
      throw ApiException.invalid();
    }
    var id = player.accountId();
    wallet.lock(id);
    var ride = find(id, rideId);
    if (ride.receipt() != null) return new Settled(ride.receipt(), profiles.of(id));

    var now = clock.instant();
    if (report.completed()
        && !Plausibility.canHaveArrived(
            ride.straight(), ride.expectedSeconds(), Duration.between(ride.startedAt(), now))) {
      throw ApiException.conflict("impossible_ride");
    }
    var receipt =
        Fares.settle(
            new Order(ride.distance(), ride.expectedSeconds(), ride.rate()),
            new Conduct(
                report.completed(),
                report.seconds(),
                report.hits(),
                report.harshSeconds(),
                report.speedingSeconds()));
    jdbc.sql(
            """
            update taxi_rides set finished_at = ?, completed = ?, stars = ?, fare = ?, tip = ?
            where account_id = ? and ride_id = ?
            """)
        .params(
            now.atOffset(UTC),
            report.completed(),
            receipt.stars(),
            receipt.fare(),
            receipt.tip(),
            id,
            rideId)
        .update();
    var pay = receipt.fare() + receipt.tip();
    if (pay > 0) wallet.change(id, pay, Wallet.TAXI, rideId);
    return new Settled(receipt, profiles.of(id));
  }

  private Ride find(long accountId, String rideId) {
    return jdbc.sql("select * from taxi_rides where account_id = ? and ride_id = ?")
        .params(accountId, rideId)
        .query(
            (row, n) ->
                new Ride(
                    row.getDouble("straight"),
                    row.getInt("distance"),
                    row.getInt("expected_seconds"),
                    row.getInt("rate"),
                    row.getTimestamp("started_at").toInstant(),
                    row.getTimestamp("finished_at") == null
                        ? null
                        : new Receipt(
                            row.getInt("stars"), row.getLong("fare"), row.getLong("tip"))))
        .optional()
        .orElseThrow(() -> ApiException.notFound("unknown_ride"));
  }

  private static boolean isCount(int value) {
    return value >= 0 && value <= MOST;
  }
}
