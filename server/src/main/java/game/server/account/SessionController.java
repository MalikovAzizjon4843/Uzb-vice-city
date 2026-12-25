package game.server.account;

import game.server.account.Profiles.Profile;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.util.Locale;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SessionController {

  public static final String COOKIE = "session";

  private static final int SIGN_UPS_PER_ADDRESS = 10;
  private static final int LOGINS_PER_ADDRESS = 60;
  private static final int LOGINS_PER_NICKNAME = 10;

  record Credentials(String nickname, String password) {}

  /** {@code profile} is null for a guest, which is not an error. */
  record SessionBody(Profile profile) {}

  private final Accounts accounts;
  private final Sessions sessions;
  private final Profiles profiles;
  private final LoginThrottle throttle;

  SessionController(
      Accounts accounts, Sessions sessions, Profiles profiles, LoginThrottle throttle) {
    this.accounts = accounts;
    this.sessions = sessions;
    this.profiles = profiles;
    this.throttle = throttle;
  }

  @PostMapping("/api/account")
  ResponseEntity<Profile> signUp(@RequestBody Credentials body, HttpServletRequest request) {
    throttle.use("sign-up " + request.getRemoteAddr(), SIGN_UPS_PER_ADDRESS);
    return signedIn(
        HttpStatus.CREATED, accounts.create(body.nickname(), body.password()), request);
  }

  @PostMapping("/api/session")
  ResponseEntity<Profile> signIn(@RequestBody Credentials body, HttpServletRequest request) {
    var address = request.getRemoteAddr();
    // Counted for the address and the nickname together, so nobody can lock another player out.
    var pair = "login " + address + " " + String.valueOf(body.nickname()).toLowerCase(Locale.ROOT);
    throttle.use("login " + address, LOGINS_PER_ADDRESS);
    throttle.use(pair, LOGINS_PER_NICKNAME);
    var id = accounts.check(body.nickname(), body.password());
    throttle.forget(pair);
    return signedIn(HttpStatus.OK, id, request);
  }

  @GetMapping("/api/session")
  SessionBody current(@CookieValue(name = COOKIE, required = false) String token) {
    return new SessionBody(sessions.find(token).map(profiles::of).orElse(null));
  }

  @DeleteMapping("/api/session")
  ResponseEntity<Void> signOut(
      @CookieValue(name = COOKIE, required = false) String token, HttpServletRequest request) {
    sessions.close(token);
    return ResponseEntity.noContent()
        .header(HttpHeaders.SET_COOKIE, cookie("", Duration.ZERO, request))
        .build();
  }

  private ResponseEntity<Profile> signedIn(HttpStatus status, long id, HttpServletRequest request) {
    return ResponseEntity.status(status)
        .header(HttpHeaders.SET_COOKIE, cookie(sessions.open(id), Sessions.LIFETIME, request))
        .body(profiles.of(id));
  }

  private static String cookie(String value, Duration age, HttpServletRequest request) {
    return ResponseCookie.from(COOKIE, value)
        .httpOnly(true)
        .sameSite("Strict")
        .secure(request.isSecure())
        .path("/api")
        .maxAge(age)
        .build()
        .toString();
  }
}
