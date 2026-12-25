package game.server.race;

import game.server.account.Profiles;
import game.server.account.SessionController;
import game.server.account.Sessions;
import game.server.garage.CarCatalogue;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.WebUtils;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/** The WebSocket at /api/race. Guests may race too, but only an account wins money. */
@Configuration(proxyBeanMethods = false)
@EnableWebSocket
class RaceSocket extends TextWebSocketHandler implements WebSocketConfigurer {

  private static final String ACCOUNT = "account";
  private static final String CONNECTION = "connection";
  private static final String BUDGET = "budget";
  private static final String STARTER_CAR = CarCatalogue.STARTER;

  /** The game sends about 16 messages a second. */
  private static final int MAX_PER_SECOND = 60;

  private final RaceHall hall;
  private final Sessions sessions;
  private final Profiles profiles;
  private final JsonMapper json;

  RaceSocket(RaceHall hall, Sessions sessions, Profiles profiles, JsonMapper json) {
    this.hall = hall;
    this.sessions = sessions;
    this.profiles = profiles;
    this.json = json;
  }

  @Override
  public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
    // Without allowed origins Spring refuses pages of any other site.
    registry.addHandler(this, "/api/race").addInterceptors(new ReadsSession());
  }

  private class ReadsSession implements HandshakeInterceptor {

    @Override
    public boolean beforeHandshake(
        ServerHttpRequest request,
        ServerHttpResponse response,
        WebSocketHandler handler,
        Map<String, Object> attributes) {
      HttpServletRequest servlet = ((ServletServerHttpRequest) request).getServletRequest();
      var cookie = WebUtils.getCookie(servlet, SessionController.COOKIE);
      sessions
          .find(cookie == null ? null : cookie.getValue())
          .ifPresent(id -> attributes.put(ACCOUNT, id));
      return true;
    }

    @Override
    public void afterHandshake(
        ServerHttpRequest request,
        ServerHttpResponse response,
        WebSocketHandler handler,
        Exception exception) {}
  }

  /** Counts messages in the current second. Used by one thread at a time. */
  private static final class Budget {
    long second;
    int used;
  }

  @Override
  public void afterConnectionEstablished(WebSocketSession session) {
    var account = (Long) session.getAttributes().get(ACCOUNT);
    var profile = account == null ? null : profiles.of(account);
    var name =
        profile == null
            ? "Mehmon " + ThreadLocalRandom.current().nextInt(1000, 10_000)
            : profile.nickname();
    var car = profile == null ? STARTER_CAR : profile.currentCar();
    var connection = new Connection(session, account, name, car, hall.now());
    session.getAttributes().put(CONNECTION, connection);
    session.getAttributes().put(BUDGET, new Budget());
    hall.open(connection);
  }

  @Override
  protected void handleTextMessage(WebSocketSession session, TextMessage message) {
    var connection = (Connection) session.getAttributes().get(CONNECTION);
    if (isTooMuch((Budget) session.getAttributes().get(BUDGET))) {
      connection.close(CloseStatus.POLICY_VIOLATION);
      return;
    }
    try {
      var read = json.readValue(message.getPayload(), ClientMessage.class);
      if (read == null) hall.refuse(connection);
      else hall.receive(connection, read);
    } catch (JacksonException e) {
      hall.refuse(connection);
    }
  }

  @Override
  public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
    var connection = (Connection) session.getAttributes().get(CONNECTION);
    if (connection != null) hall.close(connection);
  }

  private static boolean isTooMuch(Budget budget) {
    long second = System.nanoTime() / 1_000_000_000L;
    if (second != budget.second) {
      budget.second = second;
      budget.used = 0;
    }
    return ++budget.used > MAX_PER_SECOND;
  }
}
