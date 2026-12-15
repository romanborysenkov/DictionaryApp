-- Stage 1: the dictionary. Ids of entries come from the client (uuid), so they can be created offline later.

-- Uploaded files (pictures for entries). Bytes live on disk: <storage>/files/<id>.
CREATE TABLE files (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    mime       text NOT NULL,
    size       integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_user ON files (user_id);

-- A word, phrase, phrasal verb or idiom with its translations (all of them count as correct answers).
CREATE TABLE entries (
    id             uuid PRIMARY KEY,
    user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind           text NOT NULL DEFAULT 'word' CHECK (kind IN ('word', 'phrase', 'phrasal_verb', 'idiom')),
    text_en        text NOT NULL CHECK (length(text_en) BETWEEN 1 AND 200),
    translations   text[] NOT NULL DEFAULT '{}',
    transcription  text NOT NULL DEFAULT '',
    part_of_speech text NOT NULL DEFAULT '',
    examples       jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(examples) = 'array'), -- [{"en": "...", "uk": "..."}]
    notes          text NOT NULL DEFAULT '',
    level          text CHECK (level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    image_id       uuid REFERENCES files (id) ON DELETE SET NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    deleted_at     timestamptz                    -- soft delete, so other devices can learn about it when syncing
);
CREATE INDEX entries_user_created ON entries (user_id, created_at DESC) WHERE deleted_at IS NULL;
-- One live entry per English text (case-insensitive) per user.
CREATE UNIQUE INDEX entries_user_text ON entries (user_id, lower(text_en)) WHERE deleted_at IS NULL;

CREATE TABLE tags (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, name)
);

CREATE TABLE entry_tags (
    entry_id uuid NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
    tag_id   uuid NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
    PRIMARY KEY (entry_id, tag_id)
);
CREATE INDEX entry_tags_tag ON entry_tags (tag_id);
