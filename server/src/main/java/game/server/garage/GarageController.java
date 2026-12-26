package game.server.garage;

import static java.time.ZoneOffset.UTC;

import game.server.account.Profiles;
import game.server.account.Profiles.Profile;
import game.server.account.SignedIn;
import game.server.api.ApiException;
import game.server.garage.CarCatalogue.Car;
import game.server.wallet.Wallet;
import java.time.Clock;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
class GarageController {

  record Catalogue(List<Car> cars) {}

  record Choice(String carId) {}

  record PaintChoice(String paint) {}

  private final JdbcClient jdbc;
  private final Wallet wallet;
  private final Profiles profiles;
  private final Clock clock;

  GarageController(JdbcClient jdbc, Wallet wallet, Profiles profiles, Clock clock) {
    this.jdbc = jdbc;
    this.wallet = wallet;
    this.profiles = profiles;
    this.clock = clock;
  }

  @GetMapping("/api/cars")
  Catalogue catalogue() {
    return new Catalogue(CarCatalogue.CARS);
  }

  /** Buys the car and sits in it. */
  @PostMapping("/api/garage/{carId}")
  @Transactional
  public Profile buy(SignedIn player, @PathVariable String carId) {
    var car = CarCatalogue.find(carId).orElseThrow(() -> ApiException.notFound("unknown_car"));
    var id = player.accountId();
    wallet.lock(id);
    if (owns(id, carId)) throw ApiException.conflict("car_already_owned");
    wallet.change(id, -car.price(), Wallet.CAR, carId);
    jdbc.sql("insert into garage_cars (account_id, car_id, acquired_at) values (?, ?, ?)")
        .params(id, carId, clock.instant().atOffset(UTC))
        .update();
    drive(id, carId);
    return profiles.of(id);
  }

  @PutMapping("/api/garage/current")
  @Transactional
  public Profile choose(SignedIn player, @RequestBody Choice choice) {
    var id = player.accountId();
    if (!owns(id, choice.carId())) throw ApiException.conflict("car_not_owned");
    drive(id, choice.carId());
    return profiles.of(id);
  }

  @PutMapping("/api/garage/{carId}/paint")
  @Transactional
  public Profile paint(
      SignedIn player, @PathVariable String carId, @RequestBody PaintChoice choice) {
    if (choice.paint() == null || !PaintCatalogue.IDS.contains(choice.paint())) {
      throw ApiException.notFound("unknown_paint");
    }
    var painted =
        jdbc.sql("update garage_cars set paint = ? where account_id = ? and car_id = ?")
            .params(choice.paint(), player.accountId(), carId)
            .update();
    if (painted == 0) throw ApiException.conflict("car_not_owned");
    return profiles.of(player.accountId());
  }

  private boolean owns(long accountId, String carId) {
    return jdbc.sql("select exists(select from garage_cars where account_id = ? and car_id = ?)")
        .params(accountId, carId)
        .query(Boolean.class)
        .single();
  }

  private void drive(long accountId, String carId) {
    jdbc.sql("update accounts set current_car = ? where id = ?").params(carId, accountId).update();
  }
}
