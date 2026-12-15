-- Stage 4: statistics, goals and reminders.

-- The answer log goes to devices too (statistics are counted on the device, so they work offline). Rows are never
-- changed, so only inserts take a number.
ALTER TABLE review_log ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_seq');
CREATE INDEX review_log_user_sync ON review_log (user_id, sync_seq);

-- Server-wide secrets made on first start (the VAPID key pair for Web Push).
CREATE TABLE server_keys (
    name       text PRIMARY KEY,
    value      text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Browsers that agreed to receive reminders. One row per browser (endpoint); a gone browser is removed.
CREATE TABLE push_subscriptions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    endpoint   text NOT NULL UNIQUE,
    p256dh     text NOT NULL,   -- the browser's public key (base64url)
    auth       text NOT NULL,   -- the browser's auth secret (base64url)
    user_agent text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    last_ok_at timestamptz,
    failures   integer NOT NULL DEFAULT 0
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

-- A reminder goes out at most once per local day.
CREATE TABLE reminders_sent (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day     date NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, day)
);
