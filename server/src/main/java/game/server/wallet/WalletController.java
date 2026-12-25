package game.server.wallet;

import game.server.account.SignedIn;
import game.server.wallet.Wallet.Entry;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class WalletController {

  record WalletBody(List<Entry> entries) {}

  private final Wallet wallet;

  WalletController(Wallet wallet) {
    this.wallet = wallet;
  }

  @GetMapping("/api/wallet")
  WalletBody recent(SignedIn player) {
    return new WalletBody(wallet.recent(player.accountId()));
  }
}
