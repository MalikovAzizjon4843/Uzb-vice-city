package game.server.race;

import game.server.wallet.Wallet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** What a place is worth. Every car behind the winner of a prize counts, so the last one gets nothing. */
@Component
class Prizes {

  private static final Logger log = LoggerFactory.getLogger(Prizes.class);

  /** So'm for each car behind in a race of {@link #USUAL_LENGTH} metres. */
  static final long FOR_PLAYER = 4_000;

  /** Also for guests, who cost nothing to bring along. */
  static final long FOR_BOT = 1_500;

  private static final double USUAL_LENGTH = 3_000;

  private final Wallet wallet;
  private final TransactionTemplate transaction;

  Prizes(Wallet wallet, TransactionTemplate transaction) {
    this.wallet = wallet;
    this.transaction = transaction;
  }

  /**
   * By racer id, only for signed-in players who finished.
   *
   * @param order the final order
   */
  static Map<Integer, Long> of(List<Racer> order, double length) {
    var prizes = new HashMap<Integer, Long>();
    var paid = new HashSet<Long>();
    for (int i = 0; i < order.size(); i++) {
      if (!(order.get(i) instanceof PlayerRacer player)) continue;
      // One account in two browsers gets one prize.
      if (!player.finished() || player.accountId == null || !paid.add(player.accountId)) continue;
      double sum = 0;
      for (var behind : order.subList(i + 1, order.size())) {
        var rival = behind instanceof PlayerRacer p ? p.accountId : null;
        boolean real = rival != null && !rival.equals(player.accountId) && behind.finished();
        sum += real ? FOR_PLAYER : FOR_BOT;
      }
      long prize = Math.round(sum * length / USUAL_LENGTH / 100) * 100;
      if (prize > 0) prizes.put(player.id, prize);
    }
    return prizes;
  }

  /** Returns what was really paid. */
  Map<Integer, Long> pay(UUID runId, List<Racer> order, double length) {
    var prizes = of(order, length);
    for (var racer : order) {
      if (!(racer instanceof PlayerRacer player) || !prizes.containsKey(player.id)) continue;
      try {
        transaction.executeWithoutResult(
            s ->
                wallet.change(
                    player.accountId, prizes.get(player.id), Wallet.RACE, runId.toString()));
      } catch (RuntimeException e) {
        log.error("Prize of account {} for race {} was not paid", player.accountId, runId, e);
        prizes.remove(player.id);
      }
    }
    return prizes;
  }
}
