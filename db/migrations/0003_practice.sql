-- Stage 2: practice with spaced repetition (FSRS). The client runs the scheduler (so it can work offline) and sends
-- each answer with the card's new state; the server keeps the latest state and the full answer log.

-- One card per entry and direction: en_uk = see English, recall Ukrainian; uk_en = the other way round.
CREATE TABLE cards (
    entry_id    uuid NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
    direction   text NOT NULL CHECK (direction IN ('en_uk', 'uk_en')),
    user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    state       text NOT NULL CHECK (state IN ('learning', 'review', 'relearning')),
    stability   double precision NOT NULL CHECK (stability > 0),   -- days until recall drops to 90%
    difficulty  double precision NOT NULL CHECK (difficulty BETWEEN 1 AND 10),
    due         timestamptz NOT NULL,
    last_review timestamptz NOT NULL,
    reps        integer NOT NULL DEFAULT 0,
    lapses      integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL,                              -- the first answer: when the card was introduced
    PRIMARY KEY (entry_id, direction)
);
CREATE INDEX cards_user_due ON cards (user_id, due);

-- Every answer. Ids come from the client, so a resent answer is stored once.
CREATE TABLE review_log (
    id          uuid PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    entry_id    uuid NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
    direction   text NOT NULL CHECK (direction IN ('en_uk', 'uk_en')),
    rating      smallint NOT NULL CHECK (rating BETWEEN 1 AND 4),  -- 1 again, 2 hard, 3 good, 4 easy
    mode        text NOT NULL CHECK (mode IN ('flashcard', 'type', 'choice', 'listen')),
    reviewed_at timestamptz NOT NULL,
    duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0)
);
CREATE INDEX review_log_user_time ON review_log (user_id, reviewed_at);

-- Learning status of an entry: new = never practised; learned = practised both ways and remembered for 3+ weeks;
-- otherwise learning.
CREATE FUNCTION entry_status(entry uuid) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN count(*) = 0 THEN 'new'
                WHEN count(*) = 2 AND bool_and(state = 'review' AND stability >= 21) THEN 'learned'
                ELSE 'learning' END
    FROM cards WHERE entry_id = entry
$$;
