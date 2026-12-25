package game.server;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.TreeSet;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

class ContractTest extends ApiTestBase {

  @Autowired
  @Qualifier("requestMappingHandlerMapping")
  RequestMappingHandlerMapping mappings;

  @Test
  void theServerHasExactlyTheOperationsOfTheContract() {
    var served = new TreeSet<String>();
    mappings
        .getHandlerMethods()
        .keySet()
        .forEach(
            info ->
                info.getPatternValues().stream()
                    .filter(p -> p.startsWith("/api/"))
                    .forEach(
                        p ->
                            info.getMethodsCondition()
                                .getMethods()
                                .forEach(m -> served.add(m + " " + p))));
    var promised = new TreeSet<String>();
    for (var path : CONTRACT.get("paths").properties()) {
      for (var operation : path.getValue().properties()) {
        promised.add(operation.getKey().toUpperCase() + " " + path.getKey());
      }
    }
    assertThat(served).isEqualTo(promised);
  }
}
