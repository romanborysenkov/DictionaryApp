-- Stage 3: offline work and sync between devices. Every change to an entry or a card takes the next number from one
-- sequence; a device asks for "everything after number N". Writes of one user are serialised (an advisory lock in
-- the server), so numbers are committed in order and a device never skips a change.

CREATE SEQUENCE sync_seq;

ALTER TABLE entries ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_seq');
ALTER TABLE cards   ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_seq');

CREATE FUNCTION bump_sync_seq() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.sync_seq := nextval('sync_seq');
    RETURN NEW;
END
$$;

CREATE TRIGGER entries_sync_seq BEFORE UPDATE ON entries FOR EACH ROW EXECUTE FUNCTION bump_sync_seq();
CREATE TRIGGER cards_sync_seq   BEFORE UPDATE ON cards   FOR EACH ROW EXECUTE FUNCTION bump_sync_seq();

CREATE INDEX entries_user_sync ON entries (user_id, sync_seq);
CREATE INDEX cards_user_sync   ON cards (user_id, sync_seq);
