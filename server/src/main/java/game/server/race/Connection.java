package game.server.race;

import java.io.IOException;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

/**
 * One open page, and its player's seat in a room. The seat outlives the page for a while: then {@link
 * #gone} is true, and another connection may take it over. Sending happens in a thread of its own, so that a slow network holds up nobody
 * else. All fields belong to the thread of {@link RaceHall}.
 */
final class Connection {

  /** About ten seconds of a race. Whoever is further behind has lost the connection. */
  private static final int MAX_WAITING = 160;

  private static final TextMessage END = new TextMessage("");

  private final WebSocketSession session;
  private final BlockingQueue<TextMessage> waiting = new ArrayBlockingQueue<>(MAX_WAITING);

  /** Null for a guest. */
  final Long accountId;

  String name;
  String carId;

  /** Null before the first message. */
  String cityId;

  Room room;

  /** The id in the room. */
  int id;

  /** Null outside of a race. */
  PlayerRacer racer;

  /** The secret that gives the seat back. Null outside of a room. */
  String seat;

  /** The page is not connected any more, only its seat is left. */
  boolean gone;

  long lastHeard;
  long lastMoved;

  Connection(WebSocketSession session, Long accountId, String name, String carId, long now) {
    this.session = session;
    this.accountId = accountId;
    this.name = name;
    this.carId = carId;
    lastHeard = now;
    Thread.ofVirtual().name("race-send-" + session.getId()).start(this::sendAll);
  }

  void send(TextMessage message) {
    if (gone) return;
    if (!waiting.offer(message)) close(CloseStatus.SESSION_NOT_RELIABLE);
  }

  void close(CloseStatus status) {
    // Closing may wait for the other side as well.
    Thread.ofVirtual()
        .start(
            () -> {
              try {
                session.close(status);
              } catch (IOException | RuntimeException e) {
                // It is gone either way.
              }
            });
  }

  /** Call it when the session has ended. */
  void end() {
    gone = true;
    waiting.clear();
    waiting.offer(END);
  }

  private void sendAll() {
    try {
      for (var next = waiting.take(); next != END; next = waiting.take()) session.sendMessage(next);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    } catch (IOException | RuntimeException e) {
      close(CloseStatus.SESSION_NOT_RELIABLE);
    }
  }
}
