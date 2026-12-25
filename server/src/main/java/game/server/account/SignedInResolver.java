package game.server.account;

import game.server.api.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import org.springframework.web.util.WebUtils;

@Component
public class SignedInResolver implements HandlerMethodArgumentResolver {

  private final Sessions sessions;

  SignedInResolver(Sessions sessions) {
    this.sessions = sessions;
  }

  @Override
  public boolean supportsParameter(MethodParameter parameter) {
    return parameter.getParameterType() == SignedIn.class;
  }

  @Override
  public SignedIn resolveArgument(
      MethodParameter parameter,
      ModelAndViewContainer container,
      NativeWebRequest request,
      WebDataBinderFactory binders) {
    var cookie =
        WebUtils.getCookie(
            request.getNativeRequest(HttpServletRequest.class), SessionController.COOKIE);
    return sessions
        .find(cookie == null ? null : cookie.getValue())
        .map(SignedIn::new)
        .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "not_signed_in"));
  }
}
