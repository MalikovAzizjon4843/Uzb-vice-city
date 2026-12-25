package game.server.api;

import org.springframework.http.HttpStatus;

/** An answer that the client understands. The codes are listed in api/openapi.yaml. */
public class ApiException extends RuntimeException {

  private final HttpStatus status;
  private final String code;

  public ApiException(HttpStatus status, String code) {
    super(code, null, false, false);
    this.status = status;
    this.code = code;
  }

  public static ApiException invalid() {
    return new ApiException(HttpStatus.BAD_REQUEST, "invalid_request");
  }

  public static ApiException conflict(String code) {
    return new ApiException(HttpStatus.CONFLICT, code);
  }

  public static ApiException notFound(String code) {
    return new ApiException(HttpStatus.NOT_FOUND, code);
  }

  public HttpStatus status() {
    return status;
  }

  public String code() {
    return code;
  }
}
