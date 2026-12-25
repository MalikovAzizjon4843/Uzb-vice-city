package game.server.taxi;

import static org.assertj.core.api.Assertions.assertThat;

import game.server.taxi.Fares.Conduct;
import game.server.taxi.Fares.Order;
import game.server.taxi.Fares.Receipt;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class FaresTest {

  record Example(Order order, Conduct conduct, Receipt receipt) {}

  @Test
  void agreesWithTheGame() throws Exception {
    var file = Files.readString(Path.of("../api/taxi-fares.json"));
    var examples = JsonMapper.shared().readValue(file, Example[].class);
    assertThat(examples).isNotEmpty();
    for (var e : examples) {
      assertThat(Fares.settle(e.order(), e.conduct())).as("%s", e).isEqualTo(e.receipt());
    }
  }
}
