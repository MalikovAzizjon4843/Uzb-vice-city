package game.server.race;

/** Drives along the line of the route. It has no physics and nothing can stop it. */
final class BotRacer extends Racer {

  /** Half the width of a car and some room, metres. */
  private static final double CAR = 1.6;

  /** Between the axles, metres. */
  private static final double WHEELBASE = 2.6;

  /** Seconds in which a bot moves to another side of the road. */
  private static final double SIDE_TIME = 3;

  private static final double START_ROOM = 60;

  private final double[] speeds;
  private final double throttle;
  /** 0.6 and more, where 1 is a good driver. */
  private final double skill;
  /** -1 to 1 across the road. */
  private final double line;

  /** Metres from the start line. */
  private double s;
  private double side;
  /** Seconds before the bot reacts to the start. */
  private double reaction;

  BotRacer(
      int id,
      String name,
      String carId,
      Track track,
      int slot,
      long startsAt,
      double skill,
      double line,
      double reaction) {
    super(id, name, carId, track, track.grid(slot), startsAt);
    this.skill = skill;
    this.line = line;
    this.reaction = reaction;
    speeds = track.speeds(Track.GOOD);
    throttle = Track.GOOD.throttle() * skill;
    s = track.gridS(slot);
    side = track.gridSide(slot);
  }

  void driveUntil(long now) {
    while (at < now) step(Math.min(50, now - at));
  }

  /** Drives on without waiting, so that a race can end before every bot has arrived. */
  void driveToTheEnd() {
    while (!finished()) step(50);
  }

  private void step(long millis) {
    double dt = millis / 1000.0;
    if (reaction > 0) {
      reaction -= dt;
      at += millis;
      return;
    }
    // Power runs out towards the top speed.
    double push = throttle * Math.max(0.12, 1 - speed / Track.GOOD.topSpeed());
    double wanted = finished() ? 8 : track.speedAt(speeds, s + speed * dt) * skill;
    speed =
        speed < wanted
            ? Math.min(wanted, speed + push * dt)
            : Math.max(wanted, speed - Track.GOOD.braking() * dt);
    s += speed * dt;
    // It leaves its place on the grid only after the start, or the first cars would cross.
    if (s > START_ROOM) {
      double target = line * Math.max(0, track.halfWidth(s) - CAR);
      side += (target - side) * Math.min(1, dt / SIDE_TIME);
    }
    var place = track.at(s, side);
    steer = Math.clamp(Math.atan(track.signedBend(s) * WHEELBASE), -0.6, 0.6);
    heading = place.heading();
    moveTo(place.x(), place.z(), at + millis);
  }
}
