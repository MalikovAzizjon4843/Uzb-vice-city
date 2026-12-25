package game.server.garage;

import java.util.List;
import java.util.Optional;

/** What the garage sells. How a car drives is in web/src/vehicle/cars.ts under the same id. */
public final class CarCatalogue {

  /** Every player has it from the start. */
  public static final String STARTER = "lochin";

  /** Price in so'm. */
  public record Car(String id, long price) {}

  static final List<Car> CARS =
      List.of(
          new Car(STARTER, 0),
          new Car("chumchuq", 120_000),
          new Car("burgut", 350_000),
          new Car("qoplon", 700_000),
          new Car("shamol", 1_500_000));

  public static List<String> ids() {
    return CARS.stream().map(Car::id).toList();
  }

  static Optional<Car> find(String id) {
    return CARS.stream().filter(c -> c.id().equals(id)).findFirst();
  }

  private CarCatalogue() {}
}
