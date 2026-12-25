-- Money is whole so'm. accounts.balance is the sum of the account's wallet_entries.
CREATE TABLE accounts (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nickname      text        NOT NULL,
  password_hash text        NOT NULL,
  balance       bigint      NOT NULL DEFAULT 0 CHECK (balance >= 0),
  current_car   text        NOT NULL,
  created_at    timestamptz NOT NULL
);
CREATE UNIQUE INDEX accounts_nickname ON accounts (lower(nickname));

-- Only the SHA-256 of a session token is stored, so a leaked table signs nobody in.
CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  account_id bigint      NOT NULL REFERENCES accounts ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_account ON sessions (account_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE garage_cars (
  account_id  bigint      NOT NULL REFERENCES accounts ON DELETE CASCADE,
  car_id      text        NOT NULL,
  acquired_at timestamptz NOT NULL,
  PRIMARY KEY (account_id, car_id)
);
ALTER TABLE accounts ADD CONSTRAINT accounts_owns_current_car
  FOREIGN KEY (id, current_car) REFERENCES garage_cars (account_id, car_id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE wallet_entries (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id    bigint      NOT NULL REFERENCES accounts ON DELETE CASCADE,
  amount        bigint      NOT NULL CHECK (amount <> 0),
  balance_after bigint      NOT NULL CHECK (balance_after >= 0),
  kind          text        NOT NULL,
  -- What was paid for: a car id, a ride id. The same thing is never paid twice.
  subject       text        NOT NULL,
  created_at    timestamptz NOT NULL,
  UNIQUE (account_id, kind, subject)
);
CREATE INDEX wallet_entries_recent ON wallet_entries (account_id, id DESC);

-- One row for each time the game was opened. The client sends a growing total, so a repeat changes nothing.
CREATE TABLE plays (
  account_id bigint           NOT NULL REFERENCES accounts ON DELETE CASCADE,
  play_id    uuid             NOT NULL,
  city_id    text             NOT NULL,
  metres     double precision NOT NULL DEFAULT 0,
  started_at timestamptz      NOT NULL,
  updated_at timestamptz      NOT NULL,
  PRIMARY KEY (account_id, play_id)
);
