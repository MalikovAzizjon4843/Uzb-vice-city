-- The id comes from the game, so a repeated request finds the same ride.
CREATE TABLE taxi_rides (
  account_id       bigint      NOT NULL REFERENCES accounts ON DELETE CASCADE,
  ride_id          text        NOT NULL,
  city_id          text        NOT NULL,
  -- Metres in a straight line and by road.
  straight         double precision NOT NULL,
  distance         integer     NOT NULL,
  expected_seconds integer     NOT NULL,
  rate             integer     NOT NULL,
  started_at       timestamptz NOT NULL,
  finished_at      timestamptz,
  completed        boolean,
  stars            integer CHECK (stars BETWEEN 1 AND 5),
  fare             bigint  CHECK (fare >= 0),
  tip              bigint  CHECK (tip >= 0),
  PRIMARY KEY (account_id, ride_id),
  CHECK ((finished_at IS NULL) = (stars IS NULL))
);
-- One passenger at a time.
CREATE UNIQUE INDEX taxi_rides_open ON taxi_rides (account_id) WHERE finished_at IS NULL;
CREATE INDEX taxi_rides_recent ON taxi_rides (account_id, finished_at DESC);
