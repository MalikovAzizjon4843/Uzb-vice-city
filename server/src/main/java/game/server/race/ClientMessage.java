package game.server.race;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonSubTypes.Type;
import com.fasterxml.jackson.annotation.JsonTypeInfo;

/** RaceClientMessage of api/openapi.yaml. */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
  @Type(value = ClientMessage.Hello.class, name = "hello"),
  @Type(value = ClientMessage.Resume.class, name = "resume"),
  @Type(value = ClientMessage.Create.class, name = "create"),
  @Type(value = ClientMessage.Join.class, name = "join"),
  @Type(value = ClientMessage.Settings.class, name = "settings"),
  @Type(value = ClientMessage.Leave.class, name = "leave"),
  @Type(value = ClientMessage.Begin.class, name = "begin"),
  @Type(value = ClientMessage.Car.class, name = "car"),
  @Type(value = ClientMessage.Ping.class, name = "ping"),
  @Type(value = ClientMessage.State.class, name = "state")
})
sealed interface ClientMessage {

  record Hello(String cityId) implements ClientMessage {}

  record Resume(String cityId, String code, String seat) implements ClientMessage {}

  record Create(String raceId, int bots, boolean open) implements ClientMessage {}

  record Join(String code) implements ClientMessage {}

  record Settings(String raceId, int bots, boolean open) implements ClientMessage {}

  record Leave() implements ClientMessage {}

  record Begin() implements ClientMessage {}

  record Car() implements ClientMessage {}

  record Ping(double at) implements ClientMessage {}

  record State(double at, double x, double z, double heading, double speed, double steer)
      implements ClientMessage {

    /** JSON has no NaN, but 1e999 becomes infinite. */
    boolean isFinite() {
      return Double.isFinite(at + x + z + heading + speed + steer);
    }
  }
}
