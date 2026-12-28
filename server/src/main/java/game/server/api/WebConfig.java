package game.server.api;

import game.server.account.SignedInResolver;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration(proxyBeanMethods = false)
class WebConfig {

  @Bean
  Clock clock() {
    return Clock.systemUTC();
  }

  @Bean
  WebMvcConfigurer mvc(
      SignedInResolver signedIn,
      @Value("${spring.web.resources.static-locations}") String webFiles) {
    return new WebMvcConfigurer() {
      @Override
      public void addResourceHandlers(ResourceHandlerRegistry registry) {
        // The address of these files holds a hash of what is in them.
        var forever = CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable();
        registry
            .addResourceHandler("/assets/**")
            .addResourceLocations(webFiles + "assets/")
            .setCacheControl(forever);
        registry
            .addResourceHandler("/cities/*/blocks/**")
            // What the first star stands for is looked up below this folder.
            .addResourceLocations(webFiles + "cities/")
            .setCacheControl(forever);
      }

      @Override
      public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(signedIn);
      }

      @Override
      public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new OwnPagesOnly()).addPathPatterns("/api/**");
      }
    };
  }

  /**
   * Stops other sites from acting for a signed-in player. A page cannot send this header to another
   * origin without a CORS permission, and this server never gives one.
   */
  static class OwnPagesOnly implements HandlerInterceptor {

    @Override
    public boolean preHandle(
        HttpServletRequest request, HttpServletResponse response, Object handler) {
      // Players' data must not stay in a shared cache.
      response.setHeader("Cache-Control", "no-store");
      if (!request.getMethod().equals("GET") && request.getHeader("X-Game-Client") == null) {
        throw new ApiException(HttpStatus.FORBIDDEN, "foreign_request");
      }
      return true;
    }
  }
}
