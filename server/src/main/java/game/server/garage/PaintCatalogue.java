package game.server.garage;

import java.util.Set;

/** Colours for every car, all free. How they look is in web/src/vehicle/paints.ts under the same id. */
final class PaintCatalogue {

  static final Set<String> IDS =
      Set.of("white", "silver", "black", "red", "orange", "yellow", "green", "blue");

  private PaintCatalogue() {}
}
