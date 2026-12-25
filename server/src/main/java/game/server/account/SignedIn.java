package game.server.account;

/** Ask for it as a controller argument: the request then needs a valid session. */
public record SignedIn(long accountId) {}
