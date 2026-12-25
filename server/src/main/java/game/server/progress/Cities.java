package game.server.progress;

import game.server.api.ApiException;
import java.io.IOException;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The cities of the game. The build copies cities/*.json, so a new city needs no code here. */
@Component
public class Cities {

  /** Metres from the city centre, x east and z south. */
  public record Bounds(double minX, double minZ, double maxX, double maxZ) {

    public boolean contains(double x, double z) {
      return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
    }
  }

  private final Map<String, Bounds> bounds;

  Cities(JsonMapper json) throws IOException {
    var files = new PathMatchingResourcePatternResolver().getResources("classpath:/cities/*.json");
    bounds =
        Stream.of(files)
            .map(
                file -> {
                  try (var in = file.getInputStream()) {
                    return json.readTree(in);
                  } catch (IOException e) {
                    throw new IllegalStateException("Cannot read " + file, e);
                  }
                })
            .collect(
                Collectors.toUnmodifiableMap(
                    c -> c.get("id").asString(), c -> toBounds(c.get("bounds"))));
    if (bounds.isEmpty()) throw new IllegalStateException("No city files on the classpath");
  }

  public Bounds boundsOf(String cityId) {
    var found = cityId == null ? null : bounds.get(cityId);
    if (found == null) throw ApiException.notFound("unknown_city");
    return found;
  }

  private static Bounds toBounds(JsonNode b) {
    return new Bounds(
        b.get("minX").asDouble(),
        b.get("minZ").asDouble(),
        b.get("maxX").asDouble(),
        b.get("maxZ").asDouble());
  }
}
