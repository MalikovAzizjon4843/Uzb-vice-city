package game.server;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * The server as players on the internet reach it: https ends at a proxy, which passes on their address
 * and serves the game from the same place. Speaks plain HTTP, because Java's client sets Host itself.
 */
class BehindProxyTest extends ApiTestBase {

  private static final String HOST = "some-words.example.com";

  /** Addresses for documentation, so they belong to nobody. */
  private static final String THIEF = "203.0.113.7";

  private static final String OTHER = "198.51.100.23";

  @TempDir static Path web;

  @DynamicPropertySource
  static void settings(DynamicPropertyRegistry registry) {
    registry.add("server.forward-headers-strategy", () -> "native");
    registry.add("spring.web.resources.static-locations", () -> web.toUri().toString());
  }

  @BeforeAll
  static void buildAGame() throws IOException {
    Files.writeString(web.resolve("index.html"), "<title>game</title>");
    Files.createDirectories(web.resolve("assets"));
    Files.writeString(web.resolve("assets/main-abc.js"), "run()");
    Files.createDirectories(web.resolve("cities/sandbox/blocks"));
    Files.writeString(web.resolve("cities/sandbox/manifest.json"), "{}");
    Files.write(web.resolve("cities/sandbox/blocks/0_0.bin"), new byte[10_000]);
  }

  @BeforeEach
  void startANewThrottleWindow() {
    clock.skip(Duration.ofMinutes(16));
  }

  /** The head and body of the answer. Header names are in lower case. */
  private record Reply(int status, String head, String body) {}

  private Reply ask(String method, String path, Map<String, String> headers, String body) {
    var text = new StringBuilder(method + " " + path + " HTTP/1.1\r\nHost: " + HOST + "\r\n");
    headers.forEach((name, value) -> text.append(name).append(": ").append(value).append("\r\n"));
    if (!headers.containsKey("Connection")) text.append("Connection: close\r\n");
    var bytes = body.getBytes(StandardCharsets.UTF_8);
    text.append("Content-Length: ").append(bytes.length).append("\r\n\r\n").append(body);
    try (var socket = new Socket("127.0.0.1", port)) {
      socket.setSoTimeout(5000);
      socket.getOutputStream().write(text.toString().getBytes(StandardCharsets.UTF_8));
      var in = socket.getInputStream();
      var head = new StringBuilder();
      // Byte by byte up to the end of the head, because a WebSocket stays open after it.
      while (head.indexOf("\r\n\r\n") < 0) {
        int next = in.read();
        if (next < 0) break;
        head.append((char) next);
      }
      int status = Integer.parseInt(head.substring(9, 12));
      var rest = headers.containsKey("Connection") ? "" : new String(in.readAllBytes(), StandardCharsets.UTF_8);
      return new Reply(status, head.toString(), rest);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  private Reply post(String path, String proto, String forwardedFor, String name, String password) {
    return ask(
        "POST",
        path,
        Map.of(
            "Content-Type", "application/json",
            "X-Game-Client", "web",
            "X-Forwarded-Proto", proto,
            "X-Forwarded-For", forwardedFor),
        JSON.writeValueAsString(Map.of("nickname", name, "password", password)));
  }

  private static String newName() {
    return "p" + UUID.randomUUID().toString().replace("-", "").substring(0, 15);
  }

  @Test
  void theCookieIsSecureOverHttps() {
    var name = newName();
    var signUp = post("/api/account", "https", OTHER, name, PASSWORD);
    assertThat(signUp.status()).isEqualTo(201);
    assertThat(signUp.head()).contains("; Secure", "; HttpOnly", "SameSite=Strict");
    var signIn = post("/api/session", "https", OTHER, name, PASSWORD);
    assertThat(signIn.head()).contains("; Secure");
  }

  @Test
  void theCookieStillWorksOverPlainHttp() {
    var signUp = post("/api/account", "http", OTHER, newName(), PASSWORD);
    assertThat(signUp.head()).contains("; HttpOnly").doesNotContain("Secure");
  }

  @Test
  void theLoginLimitCountsThePlayersOwnAddress() {
    var name = newName();
    post("/api/account", "https", OTHER, name, PASSWORD);
    for (int i = 0; i < 10; i++) {
      assertThat(post("/api/session", "https", THIEF, name, "wrong guess").status()).isEqualTo(401);
    }
    assertThat(post("/api/session", "https", THIEF, name, PASSWORD).status()).isEqualTo(429);
    // All of them come through the same proxy, and only the thief is stopped.
    assertThat(post("/api/session", "https", OTHER, name, PASSWORD).status()).isEqualTo(200);
  }

  @Test
  void aMadeUpAddressDoesNotHelpAgainstTheLimit() {
    var name = newName();
    // The proxy puts the real address behind whatever the visitor has sent.
    for (int i = 0; i < 10; i++) {
      post("/api/session", "https", "192.0.2." + i + ", " + THIEF, name, "wrong guess");
    }
    var next = post("/api/session", "https", "192.0.2.99, " + THIEF, name, "wrong guess");
    assertThat(next.status()).isEqualTo(429);
  }

  private int openSocket(String origin) {
    return ask(
            "GET",
            "/api/race",
            Map.of(
                "Connection", "Upgrade",
                "Upgrade", "websocket",
                "Sec-WebSocket-Version", "13",
                "Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==",
                "Origin", origin,
                "X-Forwarded-Proto", "https",
                "X-Forwarded-For", OTHER),
            "")
        .status();
  }

  @Test
  void theGamesOwnPageMayOpenAWebSocket() {
    assertThat(openSocket("https://" + HOST)).isEqualTo(101);
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "https://example.com",
        "https://other-words.example.com",
        "https://" + HOST + ".evil.example",
        "http://" + HOST,
        "https://" + HOST + ":8443",
        "null"
      })
  void refusesAWebSocketFromAnotherSite(String origin) {
    assertThat(openSocket(origin)).isEqualTo(403);
  }

  private Reply get(String path) {
    return ask("GET", path, Map.of("Accept-Encoding", "gzip"), "");
  }

  @Test
  void servesTheGameNextToTheApi() {
    var page = get("/?city=sandbox");
    assertThat(page.status()).isEqualTo(200);
    assertThat(page.body()).contains("<title>game</title>");
    assertThat(page.head()).contains("Cache-Control: no-cache");
    assertThat(get("/assets/main-abc.js").head()).contains("immutable");
    assertThat(get("/cities/sandbox/manifest.json").head()).contains("Cache-Control: no-cache");
    var block = get("/cities/sandbox/blocks/0_0.bin?v=1");
    assertThat(block.head()).contains("immutable", "Content-Encoding: gzip");
    // The game takes a 404 for a city that has not been converted.
    assertThat(get("/cities/nowhere/manifest.json").status()).isEqualTo(404);
    assertThat(get("/../application.yml").status()).isGreaterThanOrEqualTo(400);
  }
}
