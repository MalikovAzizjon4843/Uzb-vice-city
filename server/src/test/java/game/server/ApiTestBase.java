package game.server;

import static org.assertj.core.api.Assertions.assertThat;

import com.networknt.schema.InputFormat;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SpecificationVersion;
import game.server.wallet.Wallet;
import java.io.IOException;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse.BodyHandlers;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.support.TransactionTemplate;
import org.yaml.snakeyaml.Yaml;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Talks to the running server like the game does. Every answer is checked against the contract. */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@Import(ApiTestBase.TestClock.class)
abstract class ApiTestBase {

  static final JsonMapper JSON = JsonMapper.shared();
  static final JsonNode CONTRACT = readContract();
  static final String PASSWORD = "to'g'ri parol";

  @Value("${local.server.port}")
  int port;

  @Autowired JdbcClient jdbc;
  @Autowired MovableClock clock;
  @Autowired Wallet wallet;
  @Autowired TransactionTemplate transaction;

  /** Runs with the real time plus whatever a test has skipped. */
  static class MovableClock extends Clock {
    private volatile Duration skipped = Duration.ZERO;

    void skip(Duration time) {
      skipped = skipped.plus(time);
    }

    @Override
    public Instant instant() {
      return Instant.now().plus(skipped);
    }

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      throw new UnsupportedOperationException();
    }
  }

  @TestConfiguration(proxyBeanMethods = false)
  static class TestClock {
    @Bean
    @Primary
    MovableClock movableClock() {
      return new MovableClock();
    }
  }

  record Answer(int status, JsonNode body, String setCookie) {
    String code() {
      return body.get("code").asString();
    }
  }

  /** One browser with its own cookies. */
  class Browser {
    final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
    final String nickname = "p" + UUID.randomUUID().toString().replace("-", "").substring(0, 15);

    Browser signUp() {
      assertThat(
              send("POST", "/api/account", Map.of("nickname", nickname, "password", PASSWORD))
                  .status())
          .isEqualTo(201);
      return this;
    }

    Answer get(String path) {
      return send("GET", path, null);
    }

    Answer send(String method, String path, Object body) {
      return raw(method, path, body == null ? null : JSON.writeValueAsString(body), true);
    }

    Answer raw(String method, String path, String body, boolean ownPage) {
      var request =
          HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
              .header("Content-Type", "application/json")
              .method(method, body == null ? BodyPublishers.noBody() : BodyPublishers.ofString(body));
      if (ownPage) request.header("X-Game-Client", "web");
      try {
        var response = http.send(request.build(), BodyHandlers.ofString());
        checkContract(method, path, response.statusCode(), response.body());
        return new Answer(
            response.statusCode(),
            response.body().isEmpty() ? null : JSON.readTree(response.body()),
            response.headers().firstValue("Set-Cookie").orElse(null));
      } catch (IOException e) {
        throw new IllegalStateException(e);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw new IllegalStateException(e);
      }
    }

    JsonNode profile() {
      return get("/api/session").body().get("profile");
    }

    long accountId() {
      return jdbc.sql("select id from accounts where nickname = ?")
          .param(nickname)
          .query(Long.class)
          .single();
    }

    /** Money for a test, through the same door as all other money. */
    Browser earn(long amount) {
      transaction.executeWithoutResult(
          s -> wallet.change(accountId(), amount, Wallet.TAXI, UUID.randomUUID().toString()));
      return this;
    }
  }

  private static JsonNode readContract() {
    try {
      return JSON.valueToTree(new Yaml().load(Files.readString(Path.of("../api/openapi.yaml"))));
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  private static void checkContract(String method, String path, int status, String body) {
    var operation = operation(method, path);
    var answers = operation.get("responses");
    var answer = answers.has("" + status) ? answers.get("" + status) : answers.get("default");
    assertThat(answer).as("%s %s may answer %d", method, path, status).isNotNull();
    if (answer.has("$ref")) answer = CONTRACT.at(answer.get("$ref").asString().substring(1));
    if (!answer.has("content")) {
      assertThat(body).isEmpty();
      return;
    }
    // The schemas refer to each other inside the document, so it travels with the one to check.
    var schema = JSON.createObjectNode();
    schema.set("components", CONTRACT.get("components"));
    schema.set("allOf", JSON.createArrayNode().add(answer.at("/content/application~1json/schema")));
    var problems =
        SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_2020_12)
            .getSchema(schema.toString(), InputFormat.JSON)
            .validate(body, InputFormat.JSON);
    assertThat(problems).as("%s %s: %s", method, path, body).isEmpty();
  }

  private static JsonNode operation(String method, String path) {
    var paths = CONTRACT.get("paths");
    // An exact path wins over one with a parameter, as in the server.
    if (paths.has(path)) return paths.get(path).get(method.toLowerCase());
    for (var entry : paths.properties()) {
      if (path.matches(entry.getKey().replaceAll("\\{[^}]+}", "[^/]+"))) {
        return entry.getValue().get(method.toLowerCase());
      }
    }
    throw new AssertionError("Not in the contract: " + path);
  }
}
