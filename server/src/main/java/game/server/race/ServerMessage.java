package game.server.race;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonSubTypes.Type;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import game.server.race.Track.Place;
import java.util.List;

/** RaceServerMessage of api/openapi.yaml. */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
  @Type(value = ServerMessage.Lobby.class, name = "lobby"),
  @Type(value = ServerMessage.RoomState.class, name = "room"),
  @Type(value = ServerMessage.Start.class, name = "start"),
  @Type(value = ServerMessage.Positions.class, name = "positions"),
  @Type(value = ServerMessage.Closing.class, name = "closing"),
  @Type(value = ServerMessage.Results.class, name = "results"),
  @Type(value = ServerMessage.Moved.class, name = "moved"),
  @Type(value = ServerMessage.Pong.class, name = "pong"),
  @Type(value = ServerMessage.Problem.class, name = "problem")
})
sealed interface ServerMessage {

  record Lobby(String cityId, String name, List<RaceInfo> races, List<RoomInfo> rooms)
      implements ServerMessage {}

  record RaceInfo(String id, String name, int laps, double length) {}

  record RoomInfo(String code, String raceId, String host, int players, boolean running) {}

  record RoomState(
      String code,
      int you,
      String seat,
      int host,
      String raceId,
      int bots,
      boolean open,
      boolean running,
      boolean racing,
      List<RacerInfo> racers,
      List<Integer> away)
      implements ServerMessage {}

  record RacerInfo(int id, String name, String carId, boolean bot) {}

  record Start(
      RaceRoute route,
      long startsAt,
      String weather,
      double hour,
      List<RacerInfo> racers,
      List<Place> grid)
      implements ServerMessage {}

  record Positions(List<CarPosition> cars) implements ServerMessage {}

  record CarPosition(
      int id,
      long at,
      double x,
      double z,
      double heading,
      double speed,
      double steer,
      int passed,
      boolean finished) {}

  record Closing(long at) implements ServerMessage {}

  record Results(List<Result> entries) implements ServerMessage {}

  /**
   * @param millis null for who did not finish
   */
  record Result(int id, String name, String carId, boolean bot, Long millis, long prize) {}

  record Moved(double x, double z, double heading) implements ServerMessage {}

  record Pong(double at, long now) implements ServerMessage {}

  record Problem(String code) implements ServerMessage {}
}
