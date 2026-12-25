package game.server.race;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/** The circuits of every city. The build copies cities/routes/*.json. */
@Component
class Routes {

  record CityRoutes(String cityId, List<RaceRoute> races) {}

  private final Map<String, Map<String, Track>> byCity = new LinkedHashMap<>();

  Routes(JsonMapper json) throws IOException {
    var files =
        new PathMatchingResourcePatternResolver().getResources("classpath*:/cities/routes/*.json");
    for (var file : files) {
      try (var in = file.getInputStream()) {
        var city = json.readValue(in, CityRoutes.class);
        var tracks = new LinkedHashMap<String, Track>();
        for (var race : city.races()) tracks.put(race.id(), new Track(race));
        byCity.put(city.cityId(), tracks);
      }
    }
  }

  /** In the order of the city file. Empty for a city without races. */
  Stream<Track> of(String cityId) {
    return byCity.getOrDefault(cityId, Map.of()).values().stream();
  }

  /** Null when there is no such race. */
  Track find(String cityId, String raceId) {
    return raceId == null ? null : byCity.getOrDefault(cityId, Map.of()).get(raceId);
  }
}
